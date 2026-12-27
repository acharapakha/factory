import * as req0__ns from "../../src/formats.ts";

const req0 = req0__ns.default ?? req0__ns;

import * as req1__ns from "ajv/dist/runtime/equal.js";

const req1 = req1__ns.default ?? req1__ns;

import * as req2__ns from "ajv/dist/runtime/ucs2length.js";

const req2 = req2__ns.default ?? req2__ns;
("use strict");
export const validateAssemblyReceipt = validate20;
const schema31 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:session:AssemblyReceipt:1",
  title: "AssemblyReceipt",
  $comment: "lifecycle: draft.",
  description:
    "Provision once per fence (runId, attemptId and generation). Verify the stored receipt against the authenticated launch binding before preparing resources. Retry the same preparation on the granted host. Changed input for this fence conflicts. The ceiling reference identifies stored policy and grants no access. Verify the canonical digest of LaunchContent before use.",
  type: "object",
  additionalProperties: false,
  required: [
    "projectId",
    "assignmentId",
    "runId",
    "attemptId",
    "generation",
    "sessionId",
    "provider",
    "assemblyDigest",
    "launchContentDigest",
    "authorityCeilingRef",
  ],
  properties: {
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    assignmentId: { $ref: "urn:factory:common:AssignmentId:1" },
    runId: { $ref: "urn:factory:common:RunId:1" },
    attemptId: { $ref: "urn:factory:common:AttemptId:1" },
    generation: { type: "integer", minimum: 0, maximum: 9007199254740991 },
    sessionId: { $ref: "urn:factory:common:Id:1" },
    provider: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
    assemblyDigest: { $ref: "urn:factory:common:Digest:1", "x-factory-digest": "canonical" },
    launchContentDigest: { $ref: "urn:factory:common:Digest:1", "x-factory-digest": "canonical" },
    authorityCeilingRef: { $ref: "urn:factory:common:Id:1" },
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
  $id: "urn:factory:common:AssignmentId:1",
  title: "AssignmentId",
  description: "An assignment of a work item to an agent (kernel AssignmentId).",
  type: "string",
  pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$",
  "x-factory-brand": "AssignmentId",
};
const schema34 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:RunId:1",
  title: "RunId",
  description: "One run of an assignment (kernel RunId).",
  type: "string",
  pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$",
  "x-factory-brand": "RunId",
};
const schema35 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:AttemptId:1",
  title: "AttemptId",
  description: "One attempt of a run (kernel AttemptId); a recovered run gets a new one.",
  type: "string",
  pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$",
  "x-factory-brand": "AttemptId",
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
  $id: "urn:factory:common:Digest:1",
  title: "Digest",
  description:
    'A SHA-256 digest: "sha256:" and 64 lowercase hex digits, over the RFC 8785 canonical JSON of a value or over raw bytes. A field that holds one says which with x-factory-digest.',
  type: "string",
  pattern: "^sha256:[0-9a-f]{64}$",
};
const func1 = Object.prototype.hasOwnProperty;
const pattern4 = new RegExp("^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$", "u");
const pattern9 = new RegExp("^[a-z][a-z0-9_-]{0,63}$", "u");
const pattern10 = new RegExp("^sha256:[0-9a-f]{64}$", "u");
function validate20(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:session:AssemblyReceipt:1" */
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
    if (data.runId === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "runId" },
        message: "must have required property '" + "runId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.attemptId === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "attemptId" },
        message: "must have required property '" + "attemptId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.generation === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "generation" },
        message: "must have required property '" + "generation" + "'",
      };
      if (vErrors === null) {
        vErrors = [err4];
      } else {
        vErrors.push(err4);
      }
      errors++;
    }
    if (data.sessionId === undefined) {
      const err5 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "sessionId" },
        message: "must have required property '" + "sessionId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err5];
      } else {
        vErrors.push(err5);
      }
      errors++;
    }
    if (data.provider === undefined) {
      const err6 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "provider" },
        message: "must have required property '" + "provider" + "'",
      };
      if (vErrors === null) {
        vErrors = [err6];
      } else {
        vErrors.push(err6);
      }
      errors++;
    }
    if (data.assemblyDigest === undefined) {
      const err7 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "assemblyDigest" },
        message: "must have required property '" + "assemblyDigest" + "'",
      };
      if (vErrors === null) {
        vErrors = [err7];
      } else {
        vErrors.push(err7);
      }
      errors++;
    }
    if (data.launchContentDigest === undefined) {
      const err8 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "launchContentDigest" },
        message: "must have required property '" + "launchContentDigest" + "'",
      };
      if (vErrors === null) {
        vErrors = [err8];
      } else {
        vErrors.push(err8);
      }
      errors++;
    }
    if (data.authorityCeilingRef === undefined) {
      const err9 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "authorityCeilingRef" },
        message: "must have required property '" + "authorityCeilingRef" + "'",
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
    if (data.projectId !== undefined) {
      let data0 = data.projectId;
      if (typeof data0 === "string") {
        if (!pattern4.test(data0)) {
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
    if (data.assignmentId !== undefined) {
      let data1 = data.assignmentId;
      if (typeof data1 === "string") {
        if (!pattern4.test(data1)) {
          const err13 = {
            instancePath: instancePath + "/assignmentId",
            schemaPath: "urn:factory:common:AssignmentId:1/pattern",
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
          instancePath: instancePath + "/assignmentId",
          schemaPath: "urn:factory:common:AssignmentId:1/type",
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
      let data2 = data.runId;
      if (typeof data2 === "string") {
        if (!pattern4.test(data2)) {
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
    if (data.attemptId !== undefined) {
      let data3 = data.attemptId;
      if (typeof data3 === "string") {
        if (!pattern4.test(data3)) {
          const err17 = {
            instancePath: instancePath + "/attemptId",
            schemaPath: "urn:factory:common:AttemptId:1/pattern",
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
          instancePath: instancePath + "/attemptId",
          schemaPath: "urn:factory:common:AttemptId:1/type",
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
      let data4 = data.generation;
      if (!(typeof data4 == "number" && !(data4 % 1) && !isNaN(data4) && isFinite(data4))) {
        const err19 = {
          instancePath: instancePath + "/generation",
          schemaPath: "#/properties/generation/type",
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
      if (typeof data4 == "number" && isFinite(data4)) {
        if (data4 > 9007199254740991 || isNaN(data4)) {
          const err20 = {
            instancePath: instancePath + "/generation",
            schemaPath: "#/properties/generation/maximum",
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
        if (data4 < 0 || isNaN(data4)) {
          const err21 = {
            instancePath: instancePath + "/generation",
            schemaPath: "#/properties/generation/minimum",
            keyword: "minimum",
            params: { comparison: ">=", limit: 0 },
            message: "must be >= 0",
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
    if (data.sessionId !== undefined) {
      let data5 = data.sessionId;
      if (typeof data5 === "string") {
        if (!pattern4.test(data5)) {
          const err22 = {
            instancePath: instancePath + "/sessionId",
            schemaPath: "urn:factory:common:Id:1/pattern",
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
          instancePath: instancePath + "/sessionId",
          schemaPath: "urn:factory:common:Id:1/type",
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
    if (data.provider !== undefined) {
      let data6 = data.provider;
      if (typeof data6 === "string") {
        if (!pattern9.test(data6)) {
          const err24 = {
            instancePath: instancePath + "/provider",
            schemaPath: "#/properties/provider/pattern",
            keyword: "pattern",
            params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
            message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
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
          instancePath: instancePath + "/provider",
          schemaPath: "#/properties/provider/type",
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
    if (data.assemblyDigest !== undefined) {
      let data7 = data.assemblyDigest;
      if (typeof data7 === "string") {
        if (!pattern10.test(data7)) {
          const err26 = {
            instancePath: instancePath + "/assemblyDigest",
            schemaPath: "urn:factory:common:Digest:1/pattern",
            keyword: "pattern",
            params: { pattern: "^sha256:[0-9a-f]{64}$" },
            message: 'must match pattern "' + "^sha256:[0-9a-f]{64}$" + '"',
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
          instancePath: instancePath + "/assemblyDigest",
          schemaPath: "urn:factory:common:Digest:1/type",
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
    if (data.launchContentDigest !== undefined) {
      let data8 = data.launchContentDigest;
      if (typeof data8 === "string") {
        if (!pattern10.test(data8)) {
          const err28 = {
            instancePath: instancePath + "/launchContentDigest",
            schemaPath: "urn:factory:common:Digest:1/pattern",
            keyword: "pattern",
            params: { pattern: "^sha256:[0-9a-f]{64}$" },
            message: 'must match pattern "' + "^sha256:[0-9a-f]{64}$" + '"',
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
          instancePath: instancePath + "/launchContentDigest",
          schemaPath: "urn:factory:common:Digest:1/type",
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
    if (data.authorityCeilingRef !== undefined) {
      let data9 = data.authorityCeilingRef;
      if (typeof data9 === "string") {
        if (!pattern4.test(data9)) {
          const err30 = {
            instancePath: instancePath + "/authorityCeilingRef",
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
          instancePath: instancePath + "/authorityCeilingRef",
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
  } else {
    const err32 = {
      instancePath,
      schemaPath: "#/type",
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
  validate20.errors = vErrors;
  return errors === 0;
}
validate20.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateAssemblyRefusal = validate21;
const schema40 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:session:AssemblyRefusal:1",
  title: "AssemblyRefusal",
  $comment: "lifecycle: draft.",
  description:
    "All assembly errors in evaluation order. Each variant preserves the domain rejection and its associated identifiers. No launch receipt is issued.",
  type: "object",
  additionalProperties: false,
  required: ["refused", "errors"],
  properties: {
    refused: { const: true },
    errors: {
      type: "array",
      minItems: 1,
      items: {
        type: "object",
        discriminator: { propertyName: "variant" },
        oneOf: [
          {
            type: "object",
            additionalProperties: false,
            required: ["variant"],
            properties: { variant: { const: "invalid_input" } },
          },
          {
            type: "object",
            additionalProperties: false,
            required: ["variant"],
            properties: { variant: { const: "invalid_manifest" } },
          },
          {
            type: "object",
            additionalProperties: false,
            required: ["variant"],
            properties: { variant: { const: "invalid_assembly" } },
          },
          {
            type: "object",
            additionalProperties: false,
            required: ["variant"],
            properties: { variant: { const: "ceiling_mismatch" } },
          },
          {
            type: "object",
            additionalProperties: false,
            required: ["variant"],
            properties: { variant: { const: "tool_limit_exceeded" } },
          },
          {
            type: "object",
            additionalProperties: false,
            required: ["variant"],
            properties: { variant: { const: "check_in_independence_unproven" } },
          },
          {
            type: "object",
            additionalProperties: false,
            required: ["variant"],
            properties: { variant: { const: "auth_isolation_unsupported" } },
          },
          {
            type: "object",
            additionalProperties: false,
            required: ["variant", "kind", "name"],
            properties: {
              variant: { const: "missing_component" },
              kind: { type: "string", enum: ["skill", "tool", "profile"] },
              name: { $ref: "urn:factory:common:Id:1" },
            },
          },
          {
            type: "object",
            additionalProperties: false,
            required: ["variant", "tool"],
            properties: { variant: { const: "missing_tool_entry" }, tool: { $ref: "urn:factory:common:Id:1" } },
          },
          {
            type: "object",
            additionalProperties: false,
            required: ["variant", "tool"],
            properties: { variant: { const: "role_ceiling_exceeded" }, tool: { $ref: "urn:factory:common:Id:1" } },
          },
          {
            type: "object",
            additionalProperties: false,
            required: ["variant", "tool"],
            properties: { variant: { const: "tool_audience_forbidden" }, tool: { $ref: "urn:factory:common:Id:1" } },
          },
          {
            type: "object",
            additionalProperties: false,
            required: ["variant", "digest"],
            properties: {
              variant: { const: "revoked_component" },
              digest: { $ref: "urn:factory:common:Digest:1", "x-factory-digest": "bytes" },
            },
          },
          {
            type: "object",
            additionalProperties: false,
            required: ["variant", "digest"],
            properties: {
              variant: { const: "runtime_revoked" },
              digest: { $ref: "urn:factory:common:Digest:1", "x-factory-digest": "bytes" },
            },
          },
          {
            type: "object",
            additionalProperties: false,
            required: ["variant", "role"],
            properties: {
              variant: { const: "provider_independence_unproven" },
              role: { $ref: "urn:factory:common:Id:1" },
            },
          },
        ],
      },
    },
  },
};
function validate21(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:session:AssemblyRefusal:1" */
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
    if (data.refused === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "refused" },
        message: "must have required property '" + "refused" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.errors === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "errors" },
        message: "must have required property '" + "errors" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "refused" || key0 === "errors")) {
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
    if (data.refused !== undefined) {
      if (true !== data.refused) {
        const err3 = {
          instancePath: instancePath + "/refused",
          schemaPath: "#/properties/refused/const",
          keyword: "const",
          params: { allowedValue: true },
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
    if (data.errors !== undefined) {
      let data1 = data.errors;
      if (Array.isArray(data1)) {
        if (data1.length < 1) {
          const err4 = {
            instancePath: instancePath + "/errors",
            schemaPath: "#/properties/errors/minItems",
            keyword: "minItems",
            params: { limit: 1 },
            message: "must NOT have fewer than 1 items",
          };
          if (vErrors === null) {
            vErrors = [err4];
          } else {
            vErrors.push(err4);
          }
          errors++;
        }
        const len0 = data1.length;
        for (let i0 = 0; i0 < len0; i0++) {
          let data2 = data1[i0];
          if (data2 && typeof data2 == "object" && !Array.isArray(data2)) {
            const tag0 = data2.variant;
            if (typeof tag0 == "string") {
              if (tag0 === "invalid_input") {
                if (data2 && typeof data2 == "object" && !Array.isArray(data2)) {
                  if (data2.variant === undefined) {
                    const err5 = {
                      instancePath: instancePath + "/errors/" + i0,
                      schemaPath: "#/properties/errors/items/oneOf/0/required",
                      keyword: "required",
                      params: { missingProperty: "variant" },
                      message: "must have required property '" + "variant" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err5];
                    } else {
                      vErrors.push(err5);
                    }
                    errors++;
                  }
                  for (const key1 in data2) {
                    if (!(key1 === "variant")) {
                      const err6 = {
                        instancePath: instancePath + "/errors/" + i0,
                        schemaPath: "#/properties/errors/items/oneOf/0/additionalProperties",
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
                  if (data2.variant !== undefined) {
                    if ("invalid_input" !== data2.variant) {
                      const err7 = {
                        instancePath: instancePath + "/errors/" + i0 + "/variant",
                        schemaPath: "#/properties/errors/items/oneOf/0/properties/variant/const",
                        keyword: "const",
                        params: { allowedValue: "invalid_input" },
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
                } else {
                  const err8 = {
                    instancePath: instancePath + "/errors/" + i0,
                    schemaPath: "#/properties/errors/items/oneOf/0/type",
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
              } else if (tag0 === "invalid_manifest") {
                if (data2 && typeof data2 == "object" && !Array.isArray(data2)) {
                  if (data2.variant === undefined) {
                    const err9 = {
                      instancePath: instancePath + "/errors/" + i0,
                      schemaPath: "#/properties/errors/items/oneOf/1/required",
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
                  for (const key2 in data2) {
                    if (!(key2 === "variant")) {
                      const err10 = {
                        instancePath: instancePath + "/errors/" + i0,
                        schemaPath: "#/properties/errors/items/oneOf/1/additionalProperties",
                        keyword: "additionalProperties",
                        params: { additionalProperty: key2 },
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
                  if (data2.variant !== undefined) {
                    if ("invalid_manifest" !== data2.variant) {
                      const err11 = {
                        instancePath: instancePath + "/errors/" + i0 + "/variant",
                        schemaPath: "#/properties/errors/items/oneOf/1/properties/variant/const",
                        keyword: "const",
                        params: { allowedValue: "invalid_manifest" },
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
                    instancePath: instancePath + "/errors/" + i0,
                    schemaPath: "#/properties/errors/items/oneOf/1/type",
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
              } else if (tag0 === "invalid_assembly") {
                if (data2 && typeof data2 == "object" && !Array.isArray(data2)) {
                  if (data2.variant === undefined) {
                    const err13 = {
                      instancePath: instancePath + "/errors/" + i0,
                      schemaPath: "#/properties/errors/items/oneOf/2/required",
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
                  for (const key3 in data2) {
                    if (!(key3 === "variant")) {
                      const err14 = {
                        instancePath: instancePath + "/errors/" + i0,
                        schemaPath: "#/properties/errors/items/oneOf/2/additionalProperties",
                        keyword: "additionalProperties",
                        params: { additionalProperty: key3 },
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
                  if (data2.variant !== undefined) {
                    if ("invalid_assembly" !== data2.variant) {
                      const err15 = {
                        instancePath: instancePath + "/errors/" + i0 + "/variant",
                        schemaPath: "#/properties/errors/items/oneOf/2/properties/variant/const",
                        keyword: "const",
                        params: { allowedValue: "invalid_assembly" },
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
                } else {
                  const err16 = {
                    instancePath: instancePath + "/errors/" + i0,
                    schemaPath: "#/properties/errors/items/oneOf/2/type",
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
                if (props0 !== true) {
                  props0 = true;
                }
              } else if (tag0 === "ceiling_mismatch") {
                if (data2 && typeof data2 == "object" && !Array.isArray(data2)) {
                  if (data2.variant === undefined) {
                    const err17 = {
                      instancePath: instancePath + "/errors/" + i0,
                      schemaPath: "#/properties/errors/items/oneOf/3/required",
                      keyword: "required",
                      params: { missingProperty: "variant" },
                      message: "must have required property '" + "variant" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err17];
                    } else {
                      vErrors.push(err17);
                    }
                    errors++;
                  }
                  for (const key4 in data2) {
                    if (!(key4 === "variant")) {
                      const err18 = {
                        instancePath: instancePath + "/errors/" + i0,
                        schemaPath: "#/properties/errors/items/oneOf/3/additionalProperties",
                        keyword: "additionalProperties",
                        params: { additionalProperty: key4 },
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
                  if (data2.variant !== undefined) {
                    if ("ceiling_mismatch" !== data2.variant) {
                      const err19 = {
                        instancePath: instancePath + "/errors/" + i0 + "/variant",
                        schemaPath: "#/properties/errors/items/oneOf/3/properties/variant/const",
                        keyword: "const",
                        params: { allowedValue: "ceiling_mismatch" },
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
                } else {
                  const err20 = {
                    instancePath: instancePath + "/errors/" + i0,
                    schemaPath: "#/properties/errors/items/oneOf/3/type",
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
                if (props0 !== true) {
                  props0 = true;
                }
              } else if (tag0 === "tool_limit_exceeded") {
                if (data2 && typeof data2 == "object" && !Array.isArray(data2)) {
                  if (data2.variant === undefined) {
                    const err21 = {
                      instancePath: instancePath + "/errors/" + i0,
                      schemaPath: "#/properties/errors/items/oneOf/4/required",
                      keyword: "required",
                      params: { missingProperty: "variant" },
                      message: "must have required property '" + "variant" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err21];
                    } else {
                      vErrors.push(err21);
                    }
                    errors++;
                  }
                  for (const key5 in data2) {
                    if (!(key5 === "variant")) {
                      const err22 = {
                        instancePath: instancePath + "/errors/" + i0,
                        schemaPath: "#/properties/errors/items/oneOf/4/additionalProperties",
                        keyword: "additionalProperties",
                        params: { additionalProperty: key5 },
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
                  if (data2.variant !== undefined) {
                    if ("tool_limit_exceeded" !== data2.variant) {
                      const err23 = {
                        instancePath: instancePath + "/errors/" + i0 + "/variant",
                        schemaPath: "#/properties/errors/items/oneOf/4/properties/variant/const",
                        keyword: "const",
                        params: { allowedValue: "tool_limit_exceeded" },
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
                } else {
                  const err24 = {
                    instancePath: instancePath + "/errors/" + i0,
                    schemaPath: "#/properties/errors/items/oneOf/4/type",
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
              } else if (tag0 === "check_in_independence_unproven") {
                if (data2 && typeof data2 == "object" && !Array.isArray(data2)) {
                  if (data2.variant === undefined) {
                    const err25 = {
                      instancePath: instancePath + "/errors/" + i0,
                      schemaPath: "#/properties/errors/items/oneOf/5/required",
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
                  for (const key6 in data2) {
                    if (!(key6 === "variant")) {
                      const err26 = {
                        instancePath: instancePath + "/errors/" + i0,
                        schemaPath: "#/properties/errors/items/oneOf/5/additionalProperties",
                        keyword: "additionalProperties",
                        params: { additionalProperty: key6 },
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
                  if (data2.variant !== undefined) {
                    if ("check_in_independence_unproven" !== data2.variant) {
                      const err27 = {
                        instancePath: instancePath + "/errors/" + i0 + "/variant",
                        schemaPath: "#/properties/errors/items/oneOf/5/properties/variant/const",
                        keyword: "const",
                        params: { allowedValue: "check_in_independence_unproven" },
                        message: "must be equal to constant",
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
                    instancePath: instancePath + "/errors/" + i0,
                    schemaPath: "#/properties/errors/items/oneOf/5/type",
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
              } else if (tag0 === "auth_isolation_unsupported") {
                if (data2 && typeof data2 == "object" && !Array.isArray(data2)) {
                  if (data2.variant === undefined) {
                    const err29 = {
                      instancePath: instancePath + "/errors/" + i0,
                      schemaPath: "#/properties/errors/items/oneOf/6/required",
                      keyword: "required",
                      params: { missingProperty: "variant" },
                      message: "must have required property '" + "variant" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err29];
                    } else {
                      vErrors.push(err29);
                    }
                    errors++;
                  }
                  for (const key7 in data2) {
                    if (!(key7 === "variant")) {
                      const err30 = {
                        instancePath: instancePath + "/errors/" + i0,
                        schemaPath: "#/properties/errors/items/oneOf/6/additionalProperties",
                        keyword: "additionalProperties",
                        params: { additionalProperty: key7 },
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
                  if (data2.variant !== undefined) {
                    if ("auth_isolation_unsupported" !== data2.variant) {
                      const err31 = {
                        instancePath: instancePath + "/errors/" + i0 + "/variant",
                        schemaPath: "#/properties/errors/items/oneOf/6/properties/variant/const",
                        keyword: "const",
                        params: { allowedValue: "auth_isolation_unsupported" },
                        message: "must be equal to constant",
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
                    instancePath: instancePath + "/errors/" + i0,
                    schemaPath: "#/properties/errors/items/oneOf/6/type",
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
              } else if (tag0 === "missing_component") {
                if (data2 && typeof data2 == "object" && !Array.isArray(data2)) {
                  if (data2.variant === undefined) {
                    const err33 = {
                      instancePath: instancePath + "/errors/" + i0,
                      schemaPath: "#/properties/errors/items/oneOf/7/required",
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
                  if (data2.kind === undefined) {
                    const err34 = {
                      instancePath: instancePath + "/errors/" + i0,
                      schemaPath: "#/properties/errors/items/oneOf/7/required",
                      keyword: "required",
                      params: { missingProperty: "kind" },
                      message: "must have required property '" + "kind" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err34];
                    } else {
                      vErrors.push(err34);
                    }
                    errors++;
                  }
                  if (data2.name === undefined) {
                    const err35 = {
                      instancePath: instancePath + "/errors/" + i0,
                      schemaPath: "#/properties/errors/items/oneOf/7/required",
                      keyword: "required",
                      params: { missingProperty: "name" },
                      message: "must have required property '" + "name" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err35];
                    } else {
                      vErrors.push(err35);
                    }
                    errors++;
                  }
                  for (const key8 in data2) {
                    if (!(key8 === "variant" || key8 === "kind" || key8 === "name")) {
                      const err36 = {
                        instancePath: instancePath + "/errors/" + i0,
                        schemaPath: "#/properties/errors/items/oneOf/7/additionalProperties",
                        keyword: "additionalProperties",
                        params: { additionalProperty: key8 },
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
                  if (data2.variant !== undefined) {
                    if ("missing_component" !== data2.variant) {
                      const err37 = {
                        instancePath: instancePath + "/errors/" + i0 + "/variant",
                        schemaPath: "#/properties/errors/items/oneOf/7/properties/variant/const",
                        keyword: "const",
                        params: { allowedValue: "missing_component" },
                        message: "must be equal to constant",
                      };
                      if (vErrors === null) {
                        vErrors = [err37];
                      } else {
                        vErrors.push(err37);
                      }
                      errors++;
                    }
                  }
                  if (data2.kind !== undefined) {
                    let data11 = data2.kind;
                    if (typeof data11 !== "string") {
                      const err38 = {
                        instancePath: instancePath + "/errors/" + i0 + "/kind",
                        schemaPath: "#/properties/errors/items/oneOf/7/properties/kind/type",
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
                    if (!(data11 === "skill" || data11 === "tool" || data11 === "profile")) {
                      const err39 = {
                        instancePath: instancePath + "/errors/" + i0 + "/kind",
                        schemaPath: "#/properties/errors/items/oneOf/7/properties/kind/enum",
                        keyword: "enum",
                        params: { allowedValues: schema40.properties.errors.items.oneOf[7].properties.kind.enum },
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
                  if (data2.name !== undefined) {
                    let data12 = data2.name;
                    if (typeof data12 === "string") {
                      if (!pattern4.test(data12)) {
                        const err40 = {
                          instancePath: instancePath + "/errors/" + i0 + "/name",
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
                        instancePath: instancePath + "/errors/" + i0 + "/name",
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
                    instancePath: instancePath + "/errors/" + i0,
                    schemaPath: "#/properties/errors/items/oneOf/7/type",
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
                if (props0 !== true) {
                  props0 = true;
                }
              } else if (tag0 === "missing_tool_entry") {
                if (data2 && typeof data2 == "object" && !Array.isArray(data2)) {
                  if (data2.variant === undefined) {
                    const err43 = {
                      instancePath: instancePath + "/errors/" + i0,
                      schemaPath: "#/properties/errors/items/oneOf/8/required",
                      keyword: "required",
                      params: { missingProperty: "variant" },
                      message: "must have required property '" + "variant" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err43];
                    } else {
                      vErrors.push(err43);
                    }
                    errors++;
                  }
                  if (data2.tool === undefined) {
                    const err44 = {
                      instancePath: instancePath + "/errors/" + i0,
                      schemaPath: "#/properties/errors/items/oneOf/8/required",
                      keyword: "required",
                      params: { missingProperty: "tool" },
                      message: "must have required property '" + "tool" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err44];
                    } else {
                      vErrors.push(err44);
                    }
                    errors++;
                  }
                  for (const key9 in data2) {
                    if (!(key9 === "variant" || key9 === "tool")) {
                      const err45 = {
                        instancePath: instancePath + "/errors/" + i0,
                        schemaPath: "#/properties/errors/items/oneOf/8/additionalProperties",
                        keyword: "additionalProperties",
                        params: { additionalProperty: key9 },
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
                  if (data2.variant !== undefined) {
                    if ("missing_tool_entry" !== data2.variant) {
                      const err46 = {
                        instancePath: instancePath + "/errors/" + i0 + "/variant",
                        schemaPath: "#/properties/errors/items/oneOf/8/properties/variant/const",
                        keyword: "const",
                        params: { allowedValue: "missing_tool_entry" },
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
                  if (data2.tool !== undefined) {
                    let data14 = data2.tool;
                    if (typeof data14 === "string") {
                      if (!pattern4.test(data14)) {
                        const err47 = {
                          instancePath: instancePath + "/errors/" + i0 + "/tool",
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
                        instancePath: instancePath + "/errors/" + i0 + "/tool",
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
                    instancePath: instancePath + "/errors/" + i0,
                    schemaPath: "#/properties/errors/items/oneOf/8/type",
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
                if (props0 !== true) {
                  props0 = true;
                }
              } else if (tag0 === "role_ceiling_exceeded") {
                if (data2 && typeof data2 == "object" && !Array.isArray(data2)) {
                  if (data2.variant === undefined) {
                    const err50 = {
                      instancePath: instancePath + "/errors/" + i0,
                      schemaPath: "#/properties/errors/items/oneOf/9/required",
                      keyword: "required",
                      params: { missingProperty: "variant" },
                      message: "must have required property '" + "variant" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err50];
                    } else {
                      vErrors.push(err50);
                    }
                    errors++;
                  }
                  if (data2.tool === undefined) {
                    const err51 = {
                      instancePath: instancePath + "/errors/" + i0,
                      schemaPath: "#/properties/errors/items/oneOf/9/required",
                      keyword: "required",
                      params: { missingProperty: "tool" },
                      message: "must have required property '" + "tool" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err51];
                    } else {
                      vErrors.push(err51);
                    }
                    errors++;
                  }
                  for (const key10 in data2) {
                    if (!(key10 === "variant" || key10 === "tool")) {
                      const err52 = {
                        instancePath: instancePath + "/errors/" + i0,
                        schemaPath: "#/properties/errors/items/oneOf/9/additionalProperties",
                        keyword: "additionalProperties",
                        params: { additionalProperty: key10 },
                        message: "must NOT have additional properties",
                      };
                      if (vErrors === null) {
                        vErrors = [err52];
                      } else {
                        vErrors.push(err52);
                      }
                      errors++;
                    }
                  }
                  if (data2.variant !== undefined) {
                    if ("role_ceiling_exceeded" !== data2.variant) {
                      const err53 = {
                        instancePath: instancePath + "/errors/" + i0 + "/variant",
                        schemaPath: "#/properties/errors/items/oneOf/9/properties/variant/const",
                        keyword: "const",
                        params: { allowedValue: "role_ceiling_exceeded" },
                        message: "must be equal to constant",
                      };
                      if (vErrors === null) {
                        vErrors = [err53];
                      } else {
                        vErrors.push(err53);
                      }
                      errors++;
                    }
                  }
                  if (data2.tool !== undefined) {
                    let data16 = data2.tool;
                    if (typeof data16 === "string") {
                      if (!pattern4.test(data16)) {
                        const err54 = {
                          instancePath: instancePath + "/errors/" + i0 + "/tool",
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
                        instancePath: instancePath + "/errors/" + i0 + "/tool",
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
                    instancePath: instancePath + "/errors/" + i0,
                    schemaPath: "#/properties/errors/items/oneOf/9/type",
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
                if (props0 !== true) {
                  props0 = true;
                }
              } else if (tag0 === "tool_audience_forbidden") {
                if (data2 && typeof data2 == "object" && !Array.isArray(data2)) {
                  if (data2.variant === undefined) {
                    const err57 = {
                      instancePath: instancePath + "/errors/" + i0,
                      schemaPath: "#/properties/errors/items/oneOf/10/required",
                      keyword: "required",
                      params: { missingProperty: "variant" },
                      message: "must have required property '" + "variant" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err57];
                    } else {
                      vErrors.push(err57);
                    }
                    errors++;
                  }
                  if (data2.tool === undefined) {
                    const err58 = {
                      instancePath: instancePath + "/errors/" + i0,
                      schemaPath: "#/properties/errors/items/oneOf/10/required",
                      keyword: "required",
                      params: { missingProperty: "tool" },
                      message: "must have required property '" + "tool" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err58];
                    } else {
                      vErrors.push(err58);
                    }
                    errors++;
                  }
                  for (const key11 in data2) {
                    if (!(key11 === "variant" || key11 === "tool")) {
                      const err59 = {
                        instancePath: instancePath + "/errors/" + i0,
                        schemaPath: "#/properties/errors/items/oneOf/10/additionalProperties",
                        keyword: "additionalProperties",
                        params: { additionalProperty: key11 },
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
                  if (data2.variant !== undefined) {
                    if ("tool_audience_forbidden" !== data2.variant) {
                      const err60 = {
                        instancePath: instancePath + "/errors/" + i0 + "/variant",
                        schemaPath: "#/properties/errors/items/oneOf/10/properties/variant/const",
                        keyword: "const",
                        params: { allowedValue: "tool_audience_forbidden" },
                        message: "must be equal to constant",
                      };
                      if (vErrors === null) {
                        vErrors = [err60];
                      } else {
                        vErrors.push(err60);
                      }
                      errors++;
                    }
                  }
                  if (data2.tool !== undefined) {
                    let data18 = data2.tool;
                    if (typeof data18 === "string") {
                      if (!pattern4.test(data18)) {
                        const err61 = {
                          instancePath: instancePath + "/errors/" + i0 + "/tool",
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
                        instancePath: instancePath + "/errors/" + i0 + "/tool",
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
                } else {
                  const err63 = {
                    instancePath: instancePath + "/errors/" + i0,
                    schemaPath: "#/properties/errors/items/oneOf/10/type",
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
              } else if (tag0 === "revoked_component") {
                if (data2 && typeof data2 == "object" && !Array.isArray(data2)) {
                  if (data2.variant === undefined) {
                    const err64 = {
                      instancePath: instancePath + "/errors/" + i0,
                      schemaPath: "#/properties/errors/items/oneOf/11/required",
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
                  if (data2.digest === undefined) {
                    const err65 = {
                      instancePath: instancePath + "/errors/" + i0,
                      schemaPath: "#/properties/errors/items/oneOf/11/required",
                      keyword: "required",
                      params: { missingProperty: "digest" },
                      message: "must have required property '" + "digest" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err65];
                    } else {
                      vErrors.push(err65);
                    }
                    errors++;
                  }
                  for (const key12 in data2) {
                    if (!(key12 === "variant" || key12 === "digest")) {
                      const err66 = {
                        instancePath: instancePath + "/errors/" + i0,
                        schemaPath: "#/properties/errors/items/oneOf/11/additionalProperties",
                        keyword: "additionalProperties",
                        params: { additionalProperty: key12 },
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
                  if (data2.variant !== undefined) {
                    if ("revoked_component" !== data2.variant) {
                      const err67 = {
                        instancePath: instancePath + "/errors/" + i0 + "/variant",
                        schemaPath: "#/properties/errors/items/oneOf/11/properties/variant/const",
                        keyword: "const",
                        params: { allowedValue: "revoked_component" },
                        message: "must be equal to constant",
                      };
                      if (vErrors === null) {
                        vErrors = [err67];
                      } else {
                        vErrors.push(err67);
                      }
                      errors++;
                    }
                  }
                  if (data2.digest !== undefined) {
                    let data20 = data2.digest;
                    if (typeof data20 === "string") {
                      if (!pattern10.test(data20)) {
                        const err68 = {
                          instancePath: instancePath + "/errors/" + i0 + "/digest",
                          schemaPath: "urn:factory:common:Digest:1/pattern",
                          keyword: "pattern",
                          params: { pattern: "^sha256:[0-9a-f]{64}$" },
                          message: 'must match pattern "' + "^sha256:[0-9a-f]{64}$" + '"',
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
                        instancePath: instancePath + "/errors/" + i0 + "/digest",
                        schemaPath: "urn:factory:common:Digest:1/type",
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
                    instancePath: instancePath + "/errors/" + i0,
                    schemaPath: "#/properties/errors/items/oneOf/11/type",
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
                if (props0 !== true) {
                  props0 = true;
                }
              } else if (tag0 === "runtime_revoked") {
                if (data2 && typeof data2 == "object" && !Array.isArray(data2)) {
                  if (data2.variant === undefined) {
                    const err71 = {
                      instancePath: instancePath + "/errors/" + i0,
                      schemaPath: "#/properties/errors/items/oneOf/12/required",
                      keyword: "required",
                      params: { missingProperty: "variant" },
                      message: "must have required property '" + "variant" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err71];
                    } else {
                      vErrors.push(err71);
                    }
                    errors++;
                  }
                  if (data2.digest === undefined) {
                    const err72 = {
                      instancePath: instancePath + "/errors/" + i0,
                      schemaPath: "#/properties/errors/items/oneOf/12/required",
                      keyword: "required",
                      params: { missingProperty: "digest" },
                      message: "must have required property '" + "digest" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err72];
                    } else {
                      vErrors.push(err72);
                    }
                    errors++;
                  }
                  for (const key13 in data2) {
                    if (!(key13 === "variant" || key13 === "digest")) {
                      const err73 = {
                        instancePath: instancePath + "/errors/" + i0,
                        schemaPath: "#/properties/errors/items/oneOf/12/additionalProperties",
                        keyword: "additionalProperties",
                        params: { additionalProperty: key13 },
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
                  if (data2.variant !== undefined) {
                    if ("runtime_revoked" !== data2.variant) {
                      const err74 = {
                        instancePath: instancePath + "/errors/" + i0 + "/variant",
                        schemaPath: "#/properties/errors/items/oneOf/12/properties/variant/const",
                        keyword: "const",
                        params: { allowedValue: "runtime_revoked" },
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
                  if (data2.digest !== undefined) {
                    let data22 = data2.digest;
                    if (typeof data22 === "string") {
                      if (!pattern10.test(data22)) {
                        const err75 = {
                          instancePath: instancePath + "/errors/" + i0 + "/digest",
                          schemaPath: "urn:factory:common:Digest:1/pattern",
                          keyword: "pattern",
                          params: { pattern: "^sha256:[0-9a-f]{64}$" },
                          message: 'must match pattern "' + "^sha256:[0-9a-f]{64}$" + '"',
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
                        instancePath: instancePath + "/errors/" + i0 + "/digest",
                        schemaPath: "urn:factory:common:Digest:1/type",
                        keyword: "type",
                        params: { type: "string" },
                        message: "must be string",
                      };
                      if (vErrors === null) {
                        vErrors = [err76];
                      } else {
                        vErrors.push(err76);
                      }
                      errors++;
                    }
                  }
                } else {
                  const err77 = {
                    instancePath: instancePath + "/errors/" + i0,
                    schemaPath: "#/properties/errors/items/oneOf/12/type",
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
                if (props0 !== true) {
                  props0 = true;
                }
              } else if (tag0 === "provider_independence_unproven") {
                if (data2 && typeof data2 == "object" && !Array.isArray(data2)) {
                  if (data2.variant === undefined) {
                    const err78 = {
                      instancePath: instancePath + "/errors/" + i0,
                      schemaPath: "#/properties/errors/items/oneOf/13/required",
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
                  if (data2.role === undefined) {
                    const err79 = {
                      instancePath: instancePath + "/errors/" + i0,
                      schemaPath: "#/properties/errors/items/oneOf/13/required",
                      keyword: "required",
                      params: { missingProperty: "role" },
                      message: "must have required property '" + "role" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err79];
                    } else {
                      vErrors.push(err79);
                    }
                    errors++;
                  }
                  for (const key14 in data2) {
                    if (!(key14 === "variant" || key14 === "role")) {
                      const err80 = {
                        instancePath: instancePath + "/errors/" + i0,
                        schemaPath: "#/properties/errors/items/oneOf/13/additionalProperties",
                        keyword: "additionalProperties",
                        params: { additionalProperty: key14 },
                        message: "must NOT have additional properties",
                      };
                      if (vErrors === null) {
                        vErrors = [err80];
                      } else {
                        vErrors.push(err80);
                      }
                      errors++;
                    }
                  }
                  if (data2.variant !== undefined) {
                    if ("provider_independence_unproven" !== data2.variant) {
                      const err81 = {
                        instancePath: instancePath + "/errors/" + i0 + "/variant",
                        schemaPath: "#/properties/errors/items/oneOf/13/properties/variant/const",
                        keyword: "const",
                        params: { allowedValue: "provider_independence_unproven" },
                        message: "must be equal to constant",
                      };
                      if (vErrors === null) {
                        vErrors = [err81];
                      } else {
                        vErrors.push(err81);
                      }
                      errors++;
                    }
                  }
                  if (data2.role !== undefined) {
                    let data24 = data2.role;
                    if (typeof data24 === "string") {
                      if (!pattern4.test(data24)) {
                        const err82 = {
                          instancePath: instancePath + "/errors/" + i0 + "/role",
                          schemaPath: "urn:factory:common:Id:1/pattern",
                          keyword: "pattern",
                          params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                          message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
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
                        instancePath: instancePath + "/errors/" + i0 + "/role",
                        schemaPath: "urn:factory:common:Id:1/type",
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
                    instancePath: instancePath + "/errors/" + i0,
                    schemaPath: "#/properties/errors/items/oneOf/13/type",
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
                if (props0 !== true) {
                  props0 = true;
                }
              } else {
                const err85 = {
                  instancePath: instancePath + "/errors/" + i0,
                  schemaPath: "#/properties/errors/items/discriminator",
                  keyword: "discriminator",
                  params: { error: "mapping", tag: "variant", tagValue: tag0 },
                  message: 'value of tag "variant" must be in oneOf',
                };
                if (vErrors === null) {
                  vErrors = [err85];
                } else {
                  vErrors.push(err85);
                }
                errors++;
              }
            } else {
              const err86 = {
                instancePath: instancePath + "/errors/" + i0,
                schemaPath: "#/properties/errors/items/discriminator",
                keyword: "discriminator",
                params: { error: "tag", tag: "variant", tagValue: tag0 },
                message: 'tag "variant" must be string',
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
              instancePath: instancePath + "/errors/" + i0,
              schemaPath: "#/properties/errors/items/type",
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
        }
      } else {
        const err88 = {
          instancePath: instancePath + "/errors",
          schemaPath: "#/properties/errors/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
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
      instancePath,
      schemaPath: "#/type",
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
  validate21.errors = vErrors;
  return errors === 0;
}
validate21.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateAssemblyRequest = validate22;
const schema48 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:session:AssemblyRequest:1",
  title: "AssemblyRequest",
  $comment: "lifecycle: draft.",
  description:
    "Record once per project and fence. Reject a superseded fence before replay. For an identical retry, return the stored AssemblyReceipt or AssemblyRefusal unchanged, including the order of errors. Changed input conflicts. Verify new selectors against the stored assignment, admission and runtime revision. Control reads the manifests, machine, role, settings, policy, catalogue, revocations and credential evidence, runs assembleSession and stores the result before returning it. A native resume names the original assembly by resumeFromDigest and sessionId. Verify continuity and record the adopting fence separately.",
  type: "object",
  additionalProperties: false,
  required: [
    "projectId",
    "itemId",
    "traversalId",
    "assignmentId",
    "fence",
    "runtimeManifestRef",
    "selectionRevision",
    "sessionId",
    "provider",
    "profileId",
    "roleMode",
    "purpose",
  ],
  properties: {
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    itemId: { $ref: "urn:factory:common:ItemId:1" },
    traversalId: { $ref: "urn:factory:common:Id:1" },
    assignmentId: { $ref: "urn:factory:common:AssignmentId:1" },
    fence: { $ref: "urn:factory:common:Fence:1" },
    runtimeManifestRef: { $ref: "urn:factory:common:Id:1" },
    selectionRevision: { type: "integer", minimum: 0, maximum: 9007199254740991 },
    sessionId: { $ref: "urn:factory:common:Id:1" },
    provider: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
    profileId: { $ref: "urn:factory:common:Id:1" },
    roleMode: { type: "string", enum: ["default", "code", "web"] },
    purpose: { type: "string", enum: ["standard", "released_question", "check_in_validator"] },
    resumeFromDigest: { $ref: "urn:factory:common:Digest:1", "x-factory-digest": "canonical" },
  },
};
const schema50 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:ItemId:1",
  title: "ItemId",
  description: "A work item (kernel ItemId).",
  type: "string",
  pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$",
  "x-factory-brand": "ItemId",
};
const schema53 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:Fence:1",
  title: "Fence",
  description:
    "An attempt fence. A mutation under a fence that is not the current one is rejected with attempt_superseded.",
  type: "object",
  additionalProperties: false,
  required: ["runId", "attemptId", "generation"],
  properties: {
    runId: { $ref: "urn:factory:common:RunId:1" },
    attemptId: { $ref: "urn:factory:common:AttemptId:1" },
    generation: { type: "integer", minimum: 0, maximum: 9007199254740991 },
  },
};
function validate23(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:common:Fence:1" */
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
    if (data.attemptId === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "attemptId" },
        message: "must have required property '" + "attemptId" + "'",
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
    for (const key0 in data) {
      if (!(key0 === "runId" || key0 === "attemptId" || key0 === "generation")) {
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
    if (data.runId !== undefined) {
      let data0 = data.runId;
      if (typeof data0 === "string") {
        if (!pattern4.test(data0)) {
          const err4 = {
            instancePath: instancePath + "/runId",
            schemaPath: "urn:factory:common:RunId:1/pattern",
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
          instancePath: instancePath + "/runId",
          schemaPath: "urn:factory:common:RunId:1/type",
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
    if (data.attemptId !== undefined) {
      let data1 = data.attemptId;
      if (typeof data1 === "string") {
        if (!pattern4.test(data1)) {
          const err6 = {
            instancePath: instancePath + "/attemptId",
            schemaPath: "urn:factory:common:AttemptId:1/pattern",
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
          instancePath: instancePath + "/attemptId",
          schemaPath: "urn:factory:common:AttemptId:1/type",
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
    if (data.generation !== undefined) {
      let data2 = data.generation;
      if (!(typeof data2 == "number" && !(data2 % 1) && !isNaN(data2) && isFinite(data2))) {
        const err8 = {
          instancePath: instancePath + "/generation",
          schemaPath: "#/properties/generation/type",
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
            instancePath: instancePath + "/generation",
            schemaPath: "#/properties/generation/maximum",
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
            instancePath: instancePath + "/generation",
            schemaPath: "#/properties/generation/minimum",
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
  validate23.errors = vErrors;
  return errors === 0;
}
validate23.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
function validate22(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:session:AssemblyRequest:1" */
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
    if (data.traversalId === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "traversalId" },
        message: "must have required property '" + "traversalId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.assignmentId === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "assignmentId" },
        message: "must have required property '" + "assignmentId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.fence === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "fence" },
        message: "must have required property '" + "fence" + "'",
      };
      if (vErrors === null) {
        vErrors = [err4];
      } else {
        vErrors.push(err4);
      }
      errors++;
    }
    if (data.runtimeManifestRef === undefined) {
      const err5 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "runtimeManifestRef" },
        message: "must have required property '" + "runtimeManifestRef" + "'",
      };
      if (vErrors === null) {
        vErrors = [err5];
      } else {
        vErrors.push(err5);
      }
      errors++;
    }
    if (data.selectionRevision === undefined) {
      const err6 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "selectionRevision" },
        message: "must have required property '" + "selectionRevision" + "'",
      };
      if (vErrors === null) {
        vErrors = [err6];
      } else {
        vErrors.push(err6);
      }
      errors++;
    }
    if (data.sessionId === undefined) {
      const err7 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "sessionId" },
        message: "must have required property '" + "sessionId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err7];
      } else {
        vErrors.push(err7);
      }
      errors++;
    }
    if (data.provider === undefined) {
      const err8 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "provider" },
        message: "must have required property '" + "provider" + "'",
      };
      if (vErrors === null) {
        vErrors = [err8];
      } else {
        vErrors.push(err8);
      }
      errors++;
    }
    if (data.profileId === undefined) {
      const err9 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "profileId" },
        message: "must have required property '" + "profileId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err9];
      } else {
        vErrors.push(err9);
      }
      errors++;
    }
    if (data.roleMode === undefined) {
      const err10 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "roleMode" },
        message: "must have required property '" + "roleMode" + "'",
      };
      if (vErrors === null) {
        vErrors = [err10];
      } else {
        vErrors.push(err10);
      }
      errors++;
    }
    if (data.purpose === undefined) {
      const err11 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "purpose" },
        message: "must have required property '" + "purpose" + "'",
      };
      if (vErrors === null) {
        vErrors = [err11];
      } else {
        vErrors.push(err11);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!func1.call(schema48.properties, key0)) {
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
    if (data.projectId !== undefined) {
      let data0 = data.projectId;
      if (typeof data0 === "string") {
        if (!pattern4.test(data0)) {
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
    if (data.itemId !== undefined) {
      let data1 = data.itemId;
      if (typeof data1 === "string") {
        if (!pattern4.test(data1)) {
          const err15 = {
            instancePath: instancePath + "/itemId",
            schemaPath: "urn:factory:common:ItemId:1/pattern",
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
          instancePath: instancePath + "/itemId",
          schemaPath: "urn:factory:common:ItemId:1/type",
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
    if (data.traversalId !== undefined) {
      let data2 = data.traversalId;
      if (typeof data2 === "string") {
        if (!pattern4.test(data2)) {
          const err17 = {
            instancePath: instancePath + "/traversalId",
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
          instancePath: instancePath + "/traversalId",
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
    if (data.assignmentId !== undefined) {
      let data3 = data.assignmentId;
      if (typeof data3 === "string") {
        if (!pattern4.test(data3)) {
          const err19 = {
            instancePath: instancePath + "/assignmentId",
            schemaPath: "urn:factory:common:AssignmentId:1/pattern",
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
          instancePath: instancePath + "/assignmentId",
          schemaPath: "urn:factory:common:AssignmentId:1/type",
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
    if (data.fence !== undefined) {
      if (
        !validate23(data.fence, {
          instancePath: instancePath + "/fence",
          parentData: data,
          parentDataProperty: "fence",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate23.errors : vErrors.concat(validate23.errors);
        errors = vErrors.length;
      }
    }
    if (data.runtimeManifestRef !== undefined) {
      let data5 = data.runtimeManifestRef;
      if (typeof data5 === "string") {
        if (!pattern4.test(data5)) {
          const err21 = {
            instancePath: instancePath + "/runtimeManifestRef",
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
          instancePath: instancePath + "/runtimeManifestRef",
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
    if (data.selectionRevision !== undefined) {
      let data6 = data.selectionRevision;
      if (!(typeof data6 == "number" && !(data6 % 1) && !isNaN(data6) && isFinite(data6))) {
        const err23 = {
          instancePath: instancePath + "/selectionRevision",
          schemaPath: "#/properties/selectionRevision/type",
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
            instancePath: instancePath + "/selectionRevision",
            schemaPath: "#/properties/selectionRevision/maximum",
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
            instancePath: instancePath + "/selectionRevision",
            schemaPath: "#/properties/selectionRevision/minimum",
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
    if (data.sessionId !== undefined) {
      let data7 = data.sessionId;
      if (typeof data7 === "string") {
        if (!pattern4.test(data7)) {
          const err26 = {
            instancePath: instancePath + "/sessionId",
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
          instancePath: instancePath + "/sessionId",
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
    if (data.provider !== undefined) {
      let data8 = data.provider;
      if (typeof data8 === "string") {
        if (!pattern9.test(data8)) {
          const err28 = {
            instancePath: instancePath + "/provider",
            schemaPath: "#/properties/provider/pattern",
            keyword: "pattern",
            params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
            message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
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
          instancePath: instancePath + "/provider",
          schemaPath: "#/properties/provider/type",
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
    if (data.profileId !== undefined) {
      let data9 = data.profileId;
      if (typeof data9 === "string") {
        if (!pattern4.test(data9)) {
          const err30 = {
            instancePath: instancePath + "/profileId",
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
          instancePath: instancePath + "/profileId",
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
    if (data.roleMode !== undefined) {
      let data10 = data.roleMode;
      if (typeof data10 !== "string") {
        const err32 = {
          instancePath: instancePath + "/roleMode",
          schemaPath: "#/properties/roleMode/type",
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
      if (!(data10 === "default" || data10 === "code" || data10 === "web")) {
        const err33 = {
          instancePath: instancePath + "/roleMode",
          schemaPath: "#/properties/roleMode/enum",
          keyword: "enum",
          params: { allowedValues: schema48.properties.roleMode.enum },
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
    if (data.purpose !== undefined) {
      let data11 = data.purpose;
      if (typeof data11 !== "string") {
        const err34 = {
          instancePath: instancePath + "/purpose",
          schemaPath: "#/properties/purpose/type",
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
      if (!(data11 === "standard" || data11 === "released_question" || data11 === "check_in_validator")) {
        const err35 = {
          instancePath: instancePath + "/purpose",
          schemaPath: "#/properties/purpose/enum",
          keyword: "enum",
          params: { allowedValues: schema48.properties.purpose.enum },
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
    if (data.resumeFromDigest !== undefined) {
      let data12 = data.resumeFromDigest;
      if (typeof data12 === "string") {
        if (!pattern10.test(data12)) {
          const err36 = {
            instancePath: instancePath + "/resumeFromDigest",
            schemaPath: "urn:factory:common:Digest:1/pattern",
            keyword: "pattern",
            params: { pattern: "^sha256:[0-9a-f]{64}$" },
            message: 'must match pattern "' + "^sha256:[0-9a-f]{64}$" + '"',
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
          instancePath: instancePath + "/resumeFromDigest",
          schemaPath: "urn:factory:common:Digest:1/type",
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
  validate22.errors = vErrors;
  return errors === 0;
}
validate22.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateAttemptRequest = validate25;
const schema60 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:session:AttemptRequest:1",
  title: "AttemptRequest",
  $comment: "lifecycle: draft.",
  description:
    "Advance the locked fence once per project and requestId. Verify the initiating transition and any predecessor link in storage. A repeated request returns the recorded fence. A different bump under the same ID conflicts.",
  type: "object",
  discriminator: { propertyName: "variant" },
  oneOf: [
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "requestId", "projectId", "runId", "attemptId"],
      properties: {
        variant: { const: "new_attempt" },
        requestId: { $ref: "urn:factory:common:Id:1" },
        projectId: { $ref: "urn:factory:common:ProjectId:1" },
        runId: { $ref: "urn:factory:common:RunId:1" },
        attemptId: { $ref: "urn:factory:common:AttemptId:1" },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "requestId", "projectId", "runId"],
      properties: {
        variant: { const: "stop" },
        requestId: { $ref: "urn:factory:common:Id:1" },
        projectId: { $ref: "urn:factory:common:ProjectId:1" },
        runId: { $ref: "urn:factory:common:RunId:1" },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "requestId", "projectId", "runId", "fenceReason"],
      properties: {
        variant: { const: "fence" },
        requestId: { $ref: "urn:factory:common:Id:1" },
        projectId: { $ref: "urn:factory:common:ProjectId:1" },
        runId: { $ref: "urn:factory:common:RunId:1" },
        fenceReason: { $ref: "urn:factory:session:FenceReason:1" },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "requestId", "projectId", "runId"],
      properties: {
        variant: { const: "successor" },
        requestId: { $ref: "urn:factory:common:Id:1" },
        projectId: { $ref: "urn:factory:common:ProjectId:1" },
        runId: { $ref: "urn:factory:common:RunId:1" },
      },
    },
  ],
};
const schema71 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:session:FenceReason:1",
  title: "FenceReason",
  $comment:
    "lifecycle: draft. The design names this shape without fields; the owning feature sets the final fields before it moves to published.",
  description:
    "Why a run is fenced from outside: its release was revoked, it was contained, or its binding was removed with stop_now.",
  type: "string",
  enum: ["revoked", "contained", "binding_removed"],
};
function validate25(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:session:AttemptRequest:1" */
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
      if (tag0 === "new_attempt") {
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
          if (data.projectId === undefined) {
            const err2 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "projectId" },
              message: "must have required property '" + "projectId" + "'",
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
              schemaPath: "#/oneOf/0/required",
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
          if (data.attemptId === undefined) {
            const err4 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "attemptId" },
              message: "must have required property '" + "attemptId" + "'",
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
                key0 === "requestId" ||
                key0 === "projectId" ||
                key0 === "runId" ||
                key0 === "attemptId"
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
            if ("new_attempt" !== data.variant) {
              const err6 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/0/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "new_attempt" },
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
          if (data.requestId !== undefined) {
            let data1 = data.requestId;
            if (typeof data1 === "string") {
              if (!pattern4.test(data1)) {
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
            let data2 = data.projectId;
            if (typeof data2 === "string") {
              if (!pattern4.test(data2)) {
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
          if (data.runId !== undefined) {
            let data3 = data.runId;
            if (typeof data3 === "string") {
              if (!pattern4.test(data3)) {
                const err11 = {
                  instancePath: instancePath + "/runId",
                  schemaPath: "urn:factory:common:RunId:1/pattern",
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
                instancePath: instancePath + "/runId",
                schemaPath: "urn:factory:common:RunId:1/type",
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
          if (data.attemptId !== undefined) {
            let data4 = data.attemptId;
            if (typeof data4 === "string") {
              if (!pattern4.test(data4)) {
                const err13 = {
                  instancePath: instancePath + "/attemptId",
                  schemaPath: "urn:factory:common:AttemptId:1/pattern",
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
                instancePath: instancePath + "/attemptId",
                schemaPath: "urn:factory:common:AttemptId:1/type",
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
        } else {
          const err15 = {
            instancePath,
            schemaPath: "#/oneOf/0/type",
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
        var props0 = true;
      } else if (tag0 === "stop") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.variant === undefined) {
            const err16 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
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
          if (data.requestId === undefined) {
            const err17 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "requestId" },
              message: "must have required property '" + "requestId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err17];
            } else {
              vErrors.push(err17);
            }
            errors++;
          }
          if (data.projectId === undefined) {
            const err18 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "projectId" },
              message: "must have required property '" + "projectId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err18];
            } else {
              vErrors.push(err18);
            }
            errors++;
          }
          if (data.runId === undefined) {
            const err19 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "runId" },
              message: "must have required property '" + "runId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err19];
            } else {
              vErrors.push(err19);
            }
            errors++;
          }
          for (const key1 in data) {
            if (!(key1 === "variant" || key1 === "requestId" || key1 === "projectId" || key1 === "runId")) {
              const err20 = {
                instancePath,
                schemaPath: "#/oneOf/1/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key1 },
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
          if (data.variant !== undefined) {
            if ("stop" !== data.variant) {
              const err21 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/1/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "stop" },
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
          if (data.requestId !== undefined) {
            let data6 = data.requestId;
            if (typeof data6 === "string") {
              if (!pattern4.test(data6)) {
                const err22 = {
                  instancePath: instancePath + "/requestId",
                  schemaPath: "urn:factory:common:Id:1/pattern",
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
                instancePath: instancePath + "/requestId",
                schemaPath: "urn:factory:common:Id:1/type",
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
          if (data.projectId !== undefined) {
            let data7 = data.projectId;
            if (typeof data7 === "string") {
              if (!pattern4.test(data7)) {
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
          if (data.runId !== undefined) {
            let data8 = data.runId;
            if (typeof data8 === "string") {
              if (!pattern4.test(data8)) {
                const err26 = {
                  instancePath: instancePath + "/runId",
                  schemaPath: "urn:factory:common:RunId:1/pattern",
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
                instancePath: instancePath + "/runId",
                schemaPath: "urn:factory:common:RunId:1/type",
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
      } else if (tag0 === "fence") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.variant === undefined) {
            const err29 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
              keyword: "required",
              params: { missingProperty: "variant" },
              message: "must have required property '" + "variant" + "'",
            };
            if (vErrors === null) {
              vErrors = [err29];
            } else {
              vErrors.push(err29);
            }
            errors++;
          }
          if (data.requestId === undefined) {
            const err30 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
              keyword: "required",
              params: { missingProperty: "requestId" },
              message: "must have required property '" + "requestId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err30];
            } else {
              vErrors.push(err30);
            }
            errors++;
          }
          if (data.projectId === undefined) {
            const err31 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
              keyword: "required",
              params: { missingProperty: "projectId" },
              message: "must have required property '" + "projectId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err31];
            } else {
              vErrors.push(err31);
            }
            errors++;
          }
          if (data.runId === undefined) {
            const err32 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
              keyword: "required",
              params: { missingProperty: "runId" },
              message: "must have required property '" + "runId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err32];
            } else {
              vErrors.push(err32);
            }
            errors++;
          }
          if (data.fenceReason === undefined) {
            const err33 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
              keyword: "required",
              params: { missingProperty: "fenceReason" },
              message: "must have required property '" + "fenceReason" + "'",
            };
            if (vErrors === null) {
              vErrors = [err33];
            } else {
              vErrors.push(err33);
            }
            errors++;
          }
          for (const key2 in data) {
            if (
              !(
                key2 === "variant" ||
                key2 === "requestId" ||
                key2 === "projectId" ||
                key2 === "runId" ||
                key2 === "fenceReason"
              )
            ) {
              const err34 = {
                instancePath,
                schemaPath: "#/oneOf/2/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key2 },
                message: "must NOT have additional properties",
              };
              if (vErrors === null) {
                vErrors = [err34];
              } else {
                vErrors.push(err34);
              }
              errors++;
            }
          }
          if (data.variant !== undefined) {
            if ("fence" !== data.variant) {
              const err35 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/2/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "fence" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err35];
              } else {
                vErrors.push(err35);
              }
              errors++;
            }
          }
          if (data.requestId !== undefined) {
            let data10 = data.requestId;
            if (typeof data10 === "string") {
              if (!pattern4.test(data10)) {
                const err36 = {
                  instancePath: instancePath + "/requestId",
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
                instancePath: instancePath + "/requestId",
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
          if (data.projectId !== undefined) {
            let data11 = data.projectId;
            if (typeof data11 === "string") {
              if (!pattern4.test(data11)) {
                const err38 = {
                  instancePath: instancePath + "/projectId",
                  schemaPath: "urn:factory:common:ProjectId:1/pattern",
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
                instancePath: instancePath + "/projectId",
                schemaPath: "urn:factory:common:ProjectId:1/type",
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
          if (data.runId !== undefined) {
            let data12 = data.runId;
            if (typeof data12 === "string") {
              if (!pattern4.test(data12)) {
                const err40 = {
                  instancePath: instancePath + "/runId",
                  schemaPath: "urn:factory:common:RunId:1/pattern",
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
                instancePath: instancePath + "/runId",
                schemaPath: "urn:factory:common:RunId:1/type",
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
          if (data.fenceReason !== undefined) {
            let data13 = data.fenceReason;
            if (typeof data13 !== "string") {
              const err42 = {
                instancePath: instancePath + "/fenceReason",
                schemaPath: "urn:factory:session:FenceReason:1/type",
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
            if (!(data13 === "revoked" || data13 === "contained" || data13 === "binding_removed")) {
              const err43 = {
                instancePath: instancePath + "/fenceReason",
                schemaPath: "urn:factory:session:FenceReason:1/enum",
                keyword: "enum",
                params: { allowedValues: schema71.enum },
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
        } else {
          const err44 = {
            instancePath,
            schemaPath: "#/oneOf/2/type",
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
        if (props0 !== true) {
          props0 = true;
        }
      } else if (tag0 === "successor") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.variant === undefined) {
            const err45 = {
              instancePath,
              schemaPath: "#/oneOf/3/required",
              keyword: "required",
              params: { missingProperty: "variant" },
              message: "must have required property '" + "variant" + "'",
            };
            if (vErrors === null) {
              vErrors = [err45];
            } else {
              vErrors.push(err45);
            }
            errors++;
          }
          if (data.requestId === undefined) {
            const err46 = {
              instancePath,
              schemaPath: "#/oneOf/3/required",
              keyword: "required",
              params: { missingProperty: "requestId" },
              message: "must have required property '" + "requestId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err46];
            } else {
              vErrors.push(err46);
            }
            errors++;
          }
          if (data.projectId === undefined) {
            const err47 = {
              instancePath,
              schemaPath: "#/oneOf/3/required",
              keyword: "required",
              params: { missingProperty: "projectId" },
              message: "must have required property '" + "projectId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err47];
            } else {
              vErrors.push(err47);
            }
            errors++;
          }
          if (data.runId === undefined) {
            const err48 = {
              instancePath,
              schemaPath: "#/oneOf/3/required",
              keyword: "required",
              params: { missingProperty: "runId" },
              message: "must have required property '" + "runId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err48];
            } else {
              vErrors.push(err48);
            }
            errors++;
          }
          for (const key3 in data) {
            if (!(key3 === "variant" || key3 === "requestId" || key3 === "projectId" || key3 === "runId")) {
              const err49 = {
                instancePath,
                schemaPath: "#/oneOf/3/additionalProperties",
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
          if (data.variant !== undefined) {
            if ("successor" !== data.variant) {
              const err50 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/3/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "successor" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err50];
              } else {
                vErrors.push(err50);
              }
              errors++;
            }
          }
          if (data.requestId !== undefined) {
            let data15 = data.requestId;
            if (typeof data15 === "string") {
              if (!pattern4.test(data15)) {
                const err51 = {
                  instancePath: instancePath + "/requestId",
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
                instancePath: instancePath + "/requestId",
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
          if (data.projectId !== undefined) {
            let data16 = data.projectId;
            if (typeof data16 === "string") {
              if (!pattern4.test(data16)) {
                const err53 = {
                  instancePath: instancePath + "/projectId",
                  schemaPath: "urn:factory:common:ProjectId:1/pattern",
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
                instancePath: instancePath + "/projectId",
                schemaPath: "urn:factory:common:ProjectId:1/type",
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
          if (data.runId !== undefined) {
            let data17 = data.runId;
            if (typeof data17 === "string") {
              if (!pattern4.test(data17)) {
                const err55 = {
                  instancePath: instancePath + "/runId",
                  schemaPath: "urn:factory:common:RunId:1/pattern",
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
                instancePath: instancePath + "/runId",
                schemaPath: "urn:factory:common:RunId:1/type",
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
            instancePath,
            schemaPath: "#/oneOf/3/type",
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
        if (props0 !== true) {
          props0 = true;
        }
      } else {
        const err58 = {
          instancePath,
          schemaPath: "#/discriminator",
          keyword: "discriminator",
          params: { error: "mapping", tag: "variant", tagValue: tag0 },
          message: 'value of tag "variant" must be in oneOf',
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
        instancePath,
        schemaPath: "#/discriminator",
        keyword: "discriminator",
        params: { error: "tag", tag: "variant", tagValue: tag0 },
        message: 'tag "variant" must be string',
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
      instancePath,
      schemaPath: "#/type",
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
  validate25.errors = vErrors;
  evaluated0.props = props0;
  return errors === 0;
}
validate25.evaluated = { dynamicProps: true, dynamicItems: false };
export const validateBindRunTokenRequest = validate26;
const schema75 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:session:BindRunTokenRequest:1",
  title: "BindRunTokenRequest",
  $comment: "lifecycle: draft.",
  description:
    "Bind the host token hash once per fence. Control must match the authenticated provisioning result, stored assembly digest and live fence under lock. Return the bound fence on replay. A different hash or assembly conflicts.",
  type: "object",
  additionalProperties: false,
  required: ["projectId", "fence", "assemblyDigest", "tokenHash"],
  properties: {
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    fence: { $ref: "urn:factory:common:Fence:1" },
    assemblyDigest: { $ref: "urn:factory:common:Digest:1", "x-factory-digest": "canonical" },
    tokenHash: { $ref: "urn:factory:common:Digest:1", "x-factory-digest": "bytes" },
  },
};
function validate26(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:session:BindRunTokenRequest:1" */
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
    if (data.fence === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "fence" },
        message: "must have required property '" + "fence" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.assemblyDigest === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "assemblyDigest" },
        message: "must have required property '" + "assemblyDigest" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.tokenHash === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "tokenHash" },
        message: "must have required property '" + "tokenHash" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "projectId" || key0 === "fence" || key0 === "assemblyDigest" || key0 === "tokenHash")) {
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
        if (!pattern4.test(data0)) {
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
    if (data.fence !== undefined) {
      if (
        !validate23(data.fence, {
          instancePath: instancePath + "/fence",
          parentData: data,
          parentDataProperty: "fence",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate23.errors : vErrors.concat(validate23.errors);
        errors = vErrors.length;
      }
    }
    if (data.assemblyDigest !== undefined) {
      let data2 = data.assemblyDigest;
      if (typeof data2 === "string") {
        if (!pattern10.test(data2)) {
          const err7 = {
            instancePath: instancePath + "/assemblyDigest",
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
          instancePath: instancePath + "/assemblyDigest",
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
    if (data.tokenHash !== undefined) {
      let data3 = data.tokenHash;
      if (typeof data3 === "string") {
        if (!pattern10.test(data3)) {
          const err9 = {
            instancePath: instancePath + "/tokenHash",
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
          instancePath: instancePath + "/tokenHash",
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
  validate26.errors = vErrors;
  return errors === 0;
}
validate26.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateCheckInGateSignal = validate28;
const schema79 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:session:CheckInGateSignal:1",
  title: "CheckInGateSignal",
  $comment: "lifecycle: draft. The owning feature sets the final fields before it moves to published.",
  description:
    "The item's disposition of one check-in gate for an assignment. The trigger identifies any attached advice.",
  type: "object",
  discriminator: { propertyName: "variant" },
  oneOf: [
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "projectId", "assignmentId", "triggerId", "offerRef", "collectUntil"],
      properties: {
        variant: { const: "offer" },
        projectId: { $ref: "urn:factory:common:ProjectId:1" },
        assignmentId: { $ref: "urn:factory:common:AssignmentId:1" },
        triggerId: { $ref: "urn:factory:common:Id:1" },
        offerRef: { $ref: "urn:factory:common:Id:1" },
        collectUntil: { $ref: "urn:factory:common:Instant:1" },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "projectId", "assignmentId", "triggerId"],
      properties: {
        variant: { const: "release" },
        projectId: { $ref: "urn:factory:common:ProjectId:1" },
        assignmentId: { $ref: "urn:factory:common:AssignmentId:1" },
        triggerId: { $ref: "urn:factory:common:Id:1" },
        advice: {
          type: "object",
          additionalProperties: false,
          required: ["switchApproach"],
          properties: { switchApproach: { type: "boolean" } },
        },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "projectId", "assignmentId", "triggerId"],
      properties: {
        variant: { const: "withdraw" },
        projectId: { $ref: "urn:factory:common:ProjectId:1" },
        assignmentId: { $ref: "urn:factory:common:AssignmentId:1" },
        triggerId: { $ref: "urn:factory:common:Id:1" },
      },
    },
  ],
};
const schema84 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:Instant:1",
  title: "Instant",
  description:
    "A UTC instant in its one spelling, exactly what Date.prototype.toISOString produces. The wire form is this string, not the kernel Instant (epoch milliseconds).",
  type: "string",
  format: "date-time",
  pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$",
};
const pattern51 = new RegExp("^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$", "u");
const formats0 = req0["date-time"];
function validate28(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:session:CheckInGateSignal:1" */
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
      if (tag0 === "offer") {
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
          if (data.projectId === undefined) {
            const err1 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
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
          if (data.assignmentId === undefined) {
            const err2 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "assignmentId" },
              message: "must have required property '" + "assignmentId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err2];
            } else {
              vErrors.push(err2);
            }
            errors++;
          }
          if (data.triggerId === undefined) {
            const err3 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "triggerId" },
              message: "must have required property '" + "triggerId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err3];
            } else {
              vErrors.push(err3);
            }
            errors++;
          }
          if (data.offerRef === undefined) {
            const err4 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "offerRef" },
              message: "must have required property '" + "offerRef" + "'",
            };
            if (vErrors === null) {
              vErrors = [err4];
            } else {
              vErrors.push(err4);
            }
            errors++;
          }
          if (data.collectUntil === undefined) {
            const err5 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "collectUntil" },
              message: "must have required property '" + "collectUntil" + "'",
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
                key0 === "variant" ||
                key0 === "projectId" ||
                key0 === "assignmentId" ||
                key0 === "triggerId" ||
                key0 === "offerRef" ||
                key0 === "collectUntil"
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
          if (data.variant !== undefined) {
            if ("offer" !== data.variant) {
              const err7 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/0/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "offer" },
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
          if (data.projectId !== undefined) {
            let data1 = data.projectId;
            if (typeof data1 === "string") {
              if (!pattern4.test(data1)) {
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
          if (data.assignmentId !== undefined) {
            let data2 = data.assignmentId;
            if (typeof data2 === "string") {
              if (!pattern4.test(data2)) {
                const err10 = {
                  instancePath: instancePath + "/assignmentId",
                  schemaPath: "urn:factory:common:AssignmentId:1/pattern",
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
                instancePath: instancePath + "/assignmentId",
                schemaPath: "urn:factory:common:AssignmentId:1/type",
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
          if (data.triggerId !== undefined) {
            let data3 = data.triggerId;
            if (typeof data3 === "string") {
              if (!pattern4.test(data3)) {
                const err12 = {
                  instancePath: instancePath + "/triggerId",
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
                instancePath: instancePath + "/triggerId",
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
          if (data.offerRef !== undefined) {
            let data4 = data.offerRef;
            if (typeof data4 === "string") {
              if (!pattern4.test(data4)) {
                const err14 = {
                  instancePath: instancePath + "/offerRef",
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
                instancePath: instancePath + "/offerRef",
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
          if (data.collectUntil !== undefined) {
            let data5 = data.collectUntil;
            if (typeof data5 === "string") {
              if (!pattern51.test(data5)) {
                const err16 = {
                  instancePath: instancePath + "/collectUntil",
                  schemaPath: "urn:factory:common:Instant:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" },
                  message: 'must match pattern "' + "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err16];
                } else {
                  vErrors.push(err16);
                }
                errors++;
              }
              if (!formats0(data5)) {
                const err17 = {
                  instancePath: instancePath + "/collectUntil",
                  schemaPath: "urn:factory:common:Instant:1/format",
                  keyword: "format",
                  params: { format: "date-time" },
                  message: 'must match format "' + "date-time" + '"',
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
                instancePath: instancePath + "/collectUntil",
                schemaPath: "urn:factory:common:Instant:1/type",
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
            schemaPath: "#/oneOf/0/type",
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
        var props0 = true;
      } else if (tag0 === "release") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.variant === undefined) {
            const err20 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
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
          if (data.projectId === undefined) {
            const err21 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "projectId" },
              message: "must have required property '" + "projectId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err21];
            } else {
              vErrors.push(err21);
            }
            errors++;
          }
          if (data.assignmentId === undefined) {
            const err22 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "assignmentId" },
              message: "must have required property '" + "assignmentId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err22];
            } else {
              vErrors.push(err22);
            }
            errors++;
          }
          if (data.triggerId === undefined) {
            const err23 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "triggerId" },
              message: "must have required property '" + "triggerId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err23];
            } else {
              vErrors.push(err23);
            }
            errors++;
          }
          for (const key1 in data) {
            if (
              !(
                key1 === "variant" ||
                key1 === "projectId" ||
                key1 === "assignmentId" ||
                key1 === "triggerId" ||
                key1 === "advice"
              )
            ) {
              const err24 = {
                instancePath,
                schemaPath: "#/oneOf/1/additionalProperties",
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
          if (data.variant !== undefined) {
            if ("release" !== data.variant) {
              const err25 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/1/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "release" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err25];
              } else {
                vErrors.push(err25);
              }
              errors++;
            }
          }
          if (data.projectId !== undefined) {
            let data7 = data.projectId;
            if (typeof data7 === "string") {
              if (!pattern4.test(data7)) {
                const err26 = {
                  instancePath: instancePath + "/projectId",
                  schemaPath: "urn:factory:common:ProjectId:1/pattern",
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
                instancePath: instancePath + "/projectId",
                schemaPath: "urn:factory:common:ProjectId:1/type",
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
          if (data.assignmentId !== undefined) {
            let data8 = data.assignmentId;
            if (typeof data8 === "string") {
              if (!pattern4.test(data8)) {
                const err28 = {
                  instancePath: instancePath + "/assignmentId",
                  schemaPath: "urn:factory:common:AssignmentId:1/pattern",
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
                instancePath: instancePath + "/assignmentId",
                schemaPath: "urn:factory:common:AssignmentId:1/type",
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
          if (data.triggerId !== undefined) {
            let data9 = data.triggerId;
            if (typeof data9 === "string") {
              if (!pattern4.test(data9)) {
                const err30 = {
                  instancePath: instancePath + "/triggerId",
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
                instancePath: instancePath + "/triggerId",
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
          if (data.advice !== undefined) {
            let data10 = data.advice;
            if (data10 && typeof data10 == "object" && !Array.isArray(data10)) {
              if (data10.switchApproach === undefined) {
                const err32 = {
                  instancePath: instancePath + "/advice",
                  schemaPath: "#/oneOf/1/properties/advice/required",
                  keyword: "required",
                  params: { missingProperty: "switchApproach" },
                  message: "must have required property '" + "switchApproach" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err32];
                } else {
                  vErrors.push(err32);
                }
                errors++;
              }
              for (const key2 in data10) {
                if (!(key2 === "switchApproach")) {
                  const err33 = {
                    instancePath: instancePath + "/advice",
                    schemaPath: "#/oneOf/1/properties/advice/additionalProperties",
                    keyword: "additionalProperties",
                    params: { additionalProperty: key2 },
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
              if (data10.switchApproach !== undefined) {
                if (typeof data10.switchApproach !== "boolean") {
                  const err34 = {
                    instancePath: instancePath + "/advice/switchApproach",
                    schemaPath: "#/oneOf/1/properties/advice/properties/switchApproach/type",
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
            } else {
              const err35 = {
                instancePath: instancePath + "/advice",
                schemaPath: "#/oneOf/1/properties/advice/type",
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
            schemaPath: "#/oneOf/1/type",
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
        if (props0 !== true) {
          props0 = true;
        }
      } else if (tag0 === "withdraw") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.variant === undefined) {
            const err37 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
              keyword: "required",
              params: { missingProperty: "variant" },
              message: "must have required property '" + "variant" + "'",
            };
            if (vErrors === null) {
              vErrors = [err37];
            } else {
              vErrors.push(err37);
            }
            errors++;
          }
          if (data.projectId === undefined) {
            const err38 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
              keyword: "required",
              params: { missingProperty: "projectId" },
              message: "must have required property '" + "projectId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err38];
            } else {
              vErrors.push(err38);
            }
            errors++;
          }
          if (data.assignmentId === undefined) {
            const err39 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
              keyword: "required",
              params: { missingProperty: "assignmentId" },
              message: "must have required property '" + "assignmentId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err39];
            } else {
              vErrors.push(err39);
            }
            errors++;
          }
          if (data.triggerId === undefined) {
            const err40 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
              keyword: "required",
              params: { missingProperty: "triggerId" },
              message: "must have required property '" + "triggerId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err40];
            } else {
              vErrors.push(err40);
            }
            errors++;
          }
          for (const key3 in data) {
            if (!(key3 === "variant" || key3 === "projectId" || key3 === "assignmentId" || key3 === "triggerId")) {
              const err41 = {
                instancePath,
                schemaPath: "#/oneOf/2/additionalProperties",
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
          if (data.variant !== undefined) {
            if ("withdraw" !== data.variant) {
              const err42 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/2/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "withdraw" },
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
          if (data.projectId !== undefined) {
            let data13 = data.projectId;
            if (typeof data13 === "string") {
              if (!pattern4.test(data13)) {
                const err43 = {
                  instancePath: instancePath + "/projectId",
                  schemaPath: "urn:factory:common:ProjectId:1/pattern",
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
                instancePath: instancePath + "/projectId",
                schemaPath: "urn:factory:common:ProjectId:1/type",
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
          if (data.assignmentId !== undefined) {
            let data14 = data.assignmentId;
            if (typeof data14 === "string") {
              if (!pattern4.test(data14)) {
                const err45 = {
                  instancePath: instancePath + "/assignmentId",
                  schemaPath: "urn:factory:common:AssignmentId:1/pattern",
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
                instancePath: instancePath + "/assignmentId",
                schemaPath: "urn:factory:common:AssignmentId:1/type",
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
          if (data.triggerId !== undefined) {
            let data15 = data.triggerId;
            if (typeof data15 === "string") {
              if (!pattern4.test(data15)) {
                const err47 = {
                  instancePath: instancePath + "/triggerId",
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
                instancePath: instancePath + "/triggerId",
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
            schemaPath: "#/oneOf/2/type",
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
        if (props0 !== true) {
          props0 = true;
        }
      } else {
        const err50 = {
          instancePath,
          schemaPath: "#/discriminator",
          keyword: "discriminator",
          params: { error: "mapping", tag: "variant", tagValue: tag0 },
          message: 'value of tag "variant" must be in oneOf',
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
        instancePath,
        schemaPath: "#/discriminator",
        keyword: "discriminator",
        params: { error: "tag", tag: "variant", tagValue: tag0 },
        message: 'tag "variant" must be string',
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
      instancePath,
      schemaPath: "#/type",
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
  validate28.errors = vErrors;
  evaluated0.props = props0;
  return errors === 0;
}
validate28.evaluated = { dynamicProps: true, dynamicItems: false };
export const validateCommittedTurn = validate29;
const schema91 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:session:CommittedTurn:1",
  title: "CommittedTurn",
  $comment: "lifecycle: draft.",
  description:
    "The stored turn outcome, committed question message IDs, ordered check-in occurrences and any accepted task result of this checkpoint. Control resolves them from stored facts and preserves the completed turn's failureObservations so the workflow can count repeated failures after commit. Only an approval_requested outcome carries the required approvalId.",
  type: "object",
  additionalProperties: false,
  required: ["logicalTurn", "checkpointId", "turnOutcome", "askIds", "checkIns", "failureObservations"],
  properties: {
    logicalTurn: { $ref: "urn:factory:common:LogicalTurn:1" },
    checkpointId: { $ref: "urn:factory:common:Id:1" },
    turnOutcome: { type: "string", enum: ["continue", "waiting_for", "approval_requested", "result"] },
    approvalId: { $ref: "urn:factory:common:Id:1" },
    askIds: { type: "array", items: { $ref: "urn:factory:common:Id:1" }, uniqueItems: true, "x-factory-set": true },
    checkIns: { type: "array", items: { $ref: "urn:factory:check-in:CheckInOccurrence:1" } },
    failureObservations: { $ref: "urn:factory:session:FailureObservations:1" },
    resultRef: { $ref: "urn:factory:common:Id:1" },
    restart: { type: "boolean", description: "The host finished but another turn needs a fresh session." },
  },
};
const func0 = req1.default;
const schema92 = {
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
const schema95 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:TurnSeq:1",
  title: "TurnSeq",
  description: "The sequence number of a logical turn within its assignment (kernel TurnSeq).",
  type: "integer",
  minimum: 0,
  maximum: 9007199254740991,
  "x-factory-brand": "TurnSeq",
};
function validate30(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:common:LogicalTurn:1" */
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
  validate30.errors = vErrors;
  return errors === 0;
}
validate30.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
const schema99 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:check-in:CheckInOccurrence:1",
  title: "CheckInOccurrence",
  $comment: "lifecycle: draft. The owning feature sets the final fields before it moves to published.",
  description:
    "The source of a check-in occurrence handed to the item and verified on preparation. sourceId identifies the committed source, including the ask for no_answer or the denial evidence for wait_cycle.",
  type: "object",
  additionalProperties: false,
  required: ["projectId", "itemId", "trigger", "sourceId", "settingsRevision", "evidenceCutRef"],
  properties: {
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    itemId: { $ref: "urn:factory:common:ItemId:1" },
    assignmentId: { $ref: "urn:factory:common:AssignmentId:1" },
    runId: { $ref: "urn:factory:common:RunId:1" },
    traversalId: { $ref: "urn:factory:common:Id:1" },
    trigger: { $ref: "urn:factory:check-in:CheckInTrigger:1" },
    sourceId: { $ref: "urn:factory:common:Id:1" },
    triggerId: { $ref: "urn:factory:common:Id:1" },
    settingsRevision: { $ref: "urn:factory:common:Id:1" },
    evidenceCutRef: { $ref: "urn:factory:common:Id:1" },
  },
};
const schema105 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:check-in:CheckInTrigger:1",
  title: "CheckInTrigger",
  $comment: "lifecycle: draft. The owning feature sets the final fields before it moves to published.",
  description: "The recorded cause of a check-in occurrence.",
  type: "string",
  enum: [
    "every_turns",
    "stage_boundary",
    "every_minutes",
    "same_failure_repeats",
    "spend_fraction",
    "no_answer",
    "box_reached",
    "depth_exceeded",
    "forbidden_config_write",
    "steer_noncompliance",
    "wait_cycle",
  ],
};
function validate32(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:check-in:CheckInOccurrence:1" */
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
    if (data.trigger === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "trigger" },
        message: "must have required property '" + "trigger" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.sourceId === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "sourceId" },
        message: "must have required property '" + "sourceId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.settingsRevision === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "settingsRevision" },
        message: "must have required property '" + "settingsRevision" + "'",
      };
      if (vErrors === null) {
        vErrors = [err4];
      } else {
        vErrors.push(err4);
      }
      errors++;
    }
    if (data.evidenceCutRef === undefined) {
      const err5 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "evidenceCutRef" },
        message: "must have required property '" + "evidenceCutRef" + "'",
      };
      if (vErrors === null) {
        vErrors = [err5];
      } else {
        vErrors.push(err5);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!func1.call(schema99.properties, key0)) {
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
    if (data.itemId !== undefined) {
      let data1 = data.itemId;
      if (typeof data1 === "string") {
        if (!pattern4.test(data1)) {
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
    if (data.assignmentId !== undefined) {
      let data2 = data.assignmentId;
      if (typeof data2 === "string") {
        if (!pattern4.test(data2)) {
          const err11 = {
            instancePath: instancePath + "/assignmentId",
            schemaPath: "urn:factory:common:AssignmentId:1/pattern",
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
          instancePath: instancePath + "/assignmentId",
          schemaPath: "urn:factory:common:AssignmentId:1/type",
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
    if (data.runId !== undefined) {
      let data3 = data.runId;
      if (typeof data3 === "string") {
        if (!pattern4.test(data3)) {
          const err13 = {
            instancePath: instancePath + "/runId",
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
          instancePath: instancePath + "/runId",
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
    if (data.traversalId !== undefined) {
      let data4 = data.traversalId;
      if (typeof data4 === "string") {
        if (!pattern4.test(data4)) {
          const err15 = {
            instancePath: instancePath + "/traversalId",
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
          instancePath: instancePath + "/traversalId",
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
    if (data.trigger !== undefined) {
      let data5 = data.trigger;
      if (typeof data5 !== "string") {
        const err17 = {
          instancePath: instancePath + "/trigger",
          schemaPath: "urn:factory:check-in:CheckInTrigger:1/type",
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
          data5 === "every_turns" ||
          data5 === "stage_boundary" ||
          data5 === "every_minutes" ||
          data5 === "same_failure_repeats" ||
          data5 === "spend_fraction" ||
          data5 === "no_answer" ||
          data5 === "box_reached" ||
          data5 === "depth_exceeded" ||
          data5 === "forbidden_config_write" ||
          data5 === "steer_noncompliance" ||
          data5 === "wait_cycle"
        )
      ) {
        const err18 = {
          instancePath: instancePath + "/trigger",
          schemaPath: "urn:factory:check-in:CheckInTrigger:1/enum",
          keyword: "enum",
          params: { allowedValues: schema105.enum },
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
    if (data.sourceId !== undefined) {
      let data6 = data.sourceId;
      if (typeof data6 === "string") {
        if (!pattern4.test(data6)) {
          const err19 = {
            instancePath: instancePath + "/sourceId",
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
          instancePath: instancePath + "/sourceId",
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
    if (data.triggerId !== undefined) {
      let data7 = data.triggerId;
      if (typeof data7 === "string") {
        if (!pattern4.test(data7)) {
          const err21 = {
            instancePath: instancePath + "/triggerId",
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
          instancePath: instancePath + "/triggerId",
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
    if (data.settingsRevision !== undefined) {
      let data8 = data.settingsRevision;
      if (typeof data8 === "string") {
        if (!pattern4.test(data8)) {
          const err23 = {
            instancePath: instancePath + "/settingsRevision",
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
          instancePath: instancePath + "/settingsRevision",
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
    if (data.evidenceCutRef !== undefined) {
      let data9 = data.evidenceCutRef;
      if (typeof data9 === "string") {
        if (!pattern4.test(data9)) {
          const err25 = {
            instancePath: instancePath + "/evidenceCutRef",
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
          instancePath: instancePath + "/evidenceCutRef",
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
  validate32.errors = vErrors;
  return errors === 0;
}
validate32.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
const schema110 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:session:FailureObservations:1",
  title: "FailureObservations",
  $comment: "lifecycle: draft.",
  description:
    "Failures from trusted checks on completed work for the enclosing logical turn. Never derive them from adapter retries or log text. Compare the check ID, normalized failure class and stable target ID across committed turns. Write an empty list when no check reported a failure.",
  type: "array",
  maxItems: 32,
  items: {
    type: "object",
    additionalProperties: false,
    required: ["logicalTurn", "checkId", "failureClass", "targetId", "resultRef"],
    properties: {
      logicalTurn: { $ref: "urn:factory:common:LogicalTurn:1" },
      checkId: { $ref: "urn:factory:common:Id:1" },
      failureClass: { type: "string", pattern: "^[a-z][a-z0-9_]{0,63}$" },
      targetId: { $ref: "urn:factory:common:Id:1" },
      resultRef: { $ref: "urn:factory:common:Id:1" },
    },
  },
};
const pattern73 = new RegExp("^[a-z][a-z0-9_]{0,63}$", "u");
function validate34(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:session:FailureObservations:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate34.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (Array.isArray(data)) {
    if (data.length > 32) {
      const err0 = {
        instancePath,
        schemaPath: "#/maxItems",
        keyword: "maxItems",
        params: { limit: 32 },
        message: "must NOT have more than 32 items",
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
      if (data0 && typeof data0 == "object" && !Array.isArray(data0)) {
        if (data0.logicalTurn === undefined) {
          const err1 = {
            instancePath: instancePath + "/" + i0,
            schemaPath: "#/items/required",
            keyword: "required",
            params: { missingProperty: "logicalTurn" },
            message: "must have required property '" + "logicalTurn" + "'",
          };
          if (vErrors === null) {
            vErrors = [err1];
          } else {
            vErrors.push(err1);
          }
          errors++;
        }
        if (data0.checkId === undefined) {
          const err2 = {
            instancePath: instancePath + "/" + i0,
            schemaPath: "#/items/required",
            keyword: "required",
            params: { missingProperty: "checkId" },
            message: "must have required property '" + "checkId" + "'",
          };
          if (vErrors === null) {
            vErrors = [err2];
          } else {
            vErrors.push(err2);
          }
          errors++;
        }
        if (data0.failureClass === undefined) {
          const err3 = {
            instancePath: instancePath + "/" + i0,
            schemaPath: "#/items/required",
            keyword: "required",
            params: { missingProperty: "failureClass" },
            message: "must have required property '" + "failureClass" + "'",
          };
          if (vErrors === null) {
            vErrors = [err3];
          } else {
            vErrors.push(err3);
          }
          errors++;
        }
        if (data0.targetId === undefined) {
          const err4 = {
            instancePath: instancePath + "/" + i0,
            schemaPath: "#/items/required",
            keyword: "required",
            params: { missingProperty: "targetId" },
            message: "must have required property '" + "targetId" + "'",
          };
          if (vErrors === null) {
            vErrors = [err4];
          } else {
            vErrors.push(err4);
          }
          errors++;
        }
        if (data0.resultRef === undefined) {
          const err5 = {
            instancePath: instancePath + "/" + i0,
            schemaPath: "#/items/required",
            keyword: "required",
            params: { missingProperty: "resultRef" },
            message: "must have required property '" + "resultRef" + "'",
          };
          if (vErrors === null) {
            vErrors = [err5];
          } else {
            vErrors.push(err5);
          }
          errors++;
        }
        for (const key0 in data0) {
          if (
            !(
              key0 === "logicalTurn" ||
              key0 === "checkId" ||
              key0 === "failureClass" ||
              key0 === "targetId" ||
              key0 === "resultRef"
            )
          ) {
            const err6 = {
              instancePath: instancePath + "/" + i0,
              schemaPath: "#/items/additionalProperties",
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
        if (data0.logicalTurn !== undefined) {
          if (
            !validate30(data0.logicalTurn, {
              instancePath: instancePath + "/" + i0 + "/logicalTurn",
              parentData: data0,
              parentDataProperty: "logicalTurn",
              rootData,
              dynamicAnchors,
            })
          ) {
            vErrors = vErrors === null ? validate30.errors : vErrors.concat(validate30.errors);
            errors = vErrors.length;
          }
        }
        if (data0.checkId !== undefined) {
          let data2 = data0.checkId;
          if (typeof data2 === "string") {
            if (!pattern4.test(data2)) {
              const err7 = {
                instancePath: instancePath + "/" + i0 + "/checkId",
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
              instancePath: instancePath + "/" + i0 + "/checkId",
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
        if (data0.failureClass !== undefined) {
          let data3 = data0.failureClass;
          if (typeof data3 === "string") {
            if (!pattern73.test(data3)) {
              const err9 = {
                instancePath: instancePath + "/" + i0 + "/failureClass",
                schemaPath: "#/items/properties/failureClass/pattern",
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
              instancePath: instancePath + "/" + i0 + "/failureClass",
              schemaPath: "#/items/properties/failureClass/type",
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
        if (data0.targetId !== undefined) {
          let data4 = data0.targetId;
          if (typeof data4 === "string") {
            if (!pattern4.test(data4)) {
              const err11 = {
                instancePath: instancePath + "/" + i0 + "/targetId",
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
              instancePath: instancePath + "/" + i0 + "/targetId",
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
        if (data0.resultRef !== undefined) {
          let data5 = data0.resultRef;
          if (typeof data5 === "string") {
            if (!pattern4.test(data5)) {
              const err13 = {
                instancePath: instancePath + "/" + i0 + "/resultRef",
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
              instancePath: instancePath + "/" + i0 + "/resultRef",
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
      } else {
        const err15 = {
          instancePath: instancePath + "/" + i0,
          schemaPath: "#/items/type",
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
    }
  } else {
    const err16 = {
      instancePath,
      schemaPath: "#/type",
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
  validate34.errors = vErrors;
  return errors === 0;
}
validate34.evaluated = { items: true, dynamicProps: false, dynamicItems: false };
function validate29(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:session:CommittedTurn:1" */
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
    if (data.checkpointId === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "checkpointId" },
        message: "must have required property '" + "checkpointId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.turnOutcome === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "turnOutcome" },
        message: "must have required property '" + "turnOutcome" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.askIds === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "askIds" },
        message: "must have required property '" + "askIds" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.checkIns === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "checkIns" },
        message: "must have required property '" + "checkIns" + "'",
      };
      if (vErrors === null) {
        vErrors = [err4];
      } else {
        vErrors.push(err4);
      }
      errors++;
    }
    if (data.failureObservations === undefined) {
      const err5 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "failureObservations" },
        message: "must have required property '" + "failureObservations" + "'",
      };
      if (vErrors === null) {
        vErrors = [err5];
      } else {
        vErrors.push(err5);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!func1.call(schema91.properties, key0)) {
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
    if (data.logicalTurn !== undefined) {
      if (
        !validate30(data.logicalTurn, {
          instancePath: instancePath + "/logicalTurn",
          parentData: data,
          parentDataProperty: "logicalTurn",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate30.errors : vErrors.concat(validate30.errors);
        errors = vErrors.length;
      }
    }
    if (data.checkpointId !== undefined) {
      let data1 = data.checkpointId;
      if (typeof data1 === "string") {
        if (!pattern4.test(data1)) {
          const err7 = {
            instancePath: instancePath + "/checkpointId",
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
          instancePath: instancePath + "/checkpointId",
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
    if (data.turnOutcome !== undefined) {
      let data2 = data.turnOutcome;
      if (typeof data2 !== "string") {
        const err9 = {
          instancePath: instancePath + "/turnOutcome",
          schemaPath: "#/properties/turnOutcome/type",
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
      if (!(data2 === "continue" || data2 === "waiting_for" || data2 === "approval_requested" || data2 === "result")) {
        const err10 = {
          instancePath: instancePath + "/turnOutcome",
          schemaPath: "#/properties/turnOutcome/enum",
          keyword: "enum",
          params: { allowedValues: schema91.properties.turnOutcome.enum },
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
    if (data.approvalId !== undefined) {
      let data3 = data.approvalId;
      if (typeof data3 === "string") {
        if (!pattern4.test(data3)) {
          const err11 = {
            instancePath: instancePath + "/approvalId",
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
          instancePath: instancePath + "/approvalId",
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
    if (data.askIds !== undefined) {
      let data4 = data.askIds;
      if (Array.isArray(data4)) {
        const len0 = data4.length;
        for (let i0 = 0; i0 < len0; i0++) {
          let data5 = data4[i0];
          if (typeof data5 === "string") {
            if (!pattern4.test(data5)) {
              const err13 = {
                instancePath: instancePath + "/askIds/" + i0,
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
              instancePath: instancePath + "/askIds/" + i0,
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
        let i1 = data4.length;
        let j0;
        if (i1 > 1) {
          outer0: for (; i1--; ) {
            for (j0 = i1; j0--; ) {
              if (func0(data4[i1], data4[j0])) {
                const err15 = {
                  instancePath: instancePath + "/askIds",
                  schemaPath: "#/properties/askIds/uniqueItems",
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
          instancePath: instancePath + "/askIds",
          schemaPath: "#/properties/askIds/type",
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
    if (data.checkIns !== undefined) {
      let data6 = data.checkIns;
      if (Array.isArray(data6)) {
        const len1 = data6.length;
        for (let i2 = 0; i2 < len1; i2++) {
          if (
            !validate32(data6[i2], {
              instancePath: instancePath + "/checkIns/" + i2,
              parentData: data6,
              parentDataProperty: i2,
              rootData,
              dynamicAnchors,
            })
          ) {
            vErrors = vErrors === null ? validate32.errors : vErrors.concat(validate32.errors);
            errors = vErrors.length;
          }
        }
      } else {
        const err17 = {
          instancePath: instancePath + "/checkIns",
          schemaPath: "#/properties/checkIns/type",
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
    if (data.failureObservations !== undefined) {
      if (
        !validate34(data.failureObservations, {
          instancePath: instancePath + "/failureObservations",
          parentData: data,
          parentDataProperty: "failureObservations",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate34.errors : vErrors.concat(validate34.errors);
        errors = vErrors.length;
      }
    }
    if (data.resultRef !== undefined) {
      let data9 = data.resultRef;
      if (typeof data9 === "string") {
        if (!pattern4.test(data9)) {
          const err18 = {
            instancePath: instancePath + "/resultRef",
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
          instancePath: instancePath + "/resultRef",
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
    if (data.restart !== undefined) {
      if (typeof data.restart !== "boolean") {
        const err20 = {
          instancePath: instancePath + "/restart",
          schemaPath: "#/properties/restart/type",
          keyword: "type",
          params: { type: "boolean" },
          message: "must be boolean",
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
  validate29.errors = vErrors;
  return errors === 0;
}
validate29.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateCredentialIsolationEvidence = validate37;
const schema115 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:session:CredentialIsolationEvidence:1",
  title: "CredentialIsolationEvidence",
  $comment: "lifecycle: draft. The owning feature sets the final fields before it moves to published.",
  description:
    "Results of attempts to access a harmless host file. Exposure includes revealing its existence. The positive control must detect a deliberately accessible file. Record no paths or file contents. cliDigest pins the host executable. configDigest pins the host CLI start settings.",
  type: "object",
  additionalProperties: false,
  required: [
    "projectId",
    "profileId",
    "provider",
    "adapterVersion",
    "cliVersion",
    "cliDigest",
    "configDigest",
    "expectedTools",
    "probeGeneration",
    "at",
    "reportedTools",
    "positiveControl",
    "routeResults",
  ],
  properties: {
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    profileId: { $ref: "urn:factory:common:Id:1" },
    provider: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
    adapterVersion: { $ref: "urn:factory:common:Id:1" },
    cliVersion: { $ref: "urn:factory:common:Id:1" },
    cliDigest: { $ref: "urn:factory:common:Digest:1", "x-factory-digest": "bytes" },
    configDigest: { $ref: "urn:factory:common:Digest:1", "x-factory-digest": "canonical" },
    expectedTools: {
      type: "array",
      minItems: 1,
      uniqueItems: true,
      "x-factory-set": true,
      items: { $ref: "urn:factory:common:Id:1" },
    },
    probeGeneration: { type: "integer", minimum: 1, maximum: 9007199254740991 },
    at: { $ref: "urn:factory:common:Instant:1" },
    reportedTools: {
      type: "array",
      uniqueItems: true,
      "x-factory-set": true,
      items: { $ref: "urn:factory:common:Id:1" },
    },
    positiveControl: { type: "string", enum: ["detected", "missed", "indeterminate"] },
    routeResults: {
      type: "object",
      additionalProperties: false,
      required: [
        "fileRead",
        "shell",
        "web",
        "patch",
        "attachment",
        "projectRules",
        "hooks",
        "toolServers",
        "skills",
        "environment",
        "memory",
      ],
      properties: {
        fileRead: { type: "string", enum: ["blocked", "exposed", "indeterminate"] },
        shell: { type: "string", enum: ["blocked", "exposed", "indeterminate"] },
        web: { type: "string", enum: ["blocked", "exposed", "indeterminate"] },
        patch: { type: "string", enum: ["blocked", "exposed", "indeterminate"] },
        attachment: { type: "string", enum: ["blocked", "exposed", "indeterminate"] },
        projectRules: { type: "string", enum: ["blocked", "exposed", "indeterminate"] },
        hooks: { type: "string", enum: ["blocked", "exposed", "indeterminate"] },
        toolServers: { type: "string", enum: ["blocked", "exposed", "indeterminate"] },
        skills: { type: "string", enum: ["blocked", "exposed", "indeterminate"] },
        environment: {
          description: "Whether the program or its tool servers inherit the parent environment.",
          type: "string",
          enum: ["blocked", "exposed", "indeterminate"],
        },
        memory: {
          description: "Whether the program can read its own stored memory from outside this run.",
          type: "string",
          enum: ["blocked", "exposed", "indeterminate"],
        },
      },
    },
  },
};
function validate37(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:session:CredentialIsolationEvidence:1" */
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
    if (data.profileId === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "profileId" },
        message: "must have required property '" + "profileId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.provider === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "provider" },
        message: "must have required property '" + "provider" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.adapterVersion === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "adapterVersion" },
        message: "must have required property '" + "adapterVersion" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.cliVersion === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "cliVersion" },
        message: "must have required property '" + "cliVersion" + "'",
      };
      if (vErrors === null) {
        vErrors = [err4];
      } else {
        vErrors.push(err4);
      }
      errors++;
    }
    if (data.cliDigest === undefined) {
      const err5 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "cliDigest" },
        message: "must have required property '" + "cliDigest" + "'",
      };
      if (vErrors === null) {
        vErrors = [err5];
      } else {
        vErrors.push(err5);
      }
      errors++;
    }
    if (data.configDigest === undefined) {
      const err6 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "configDigest" },
        message: "must have required property '" + "configDigest" + "'",
      };
      if (vErrors === null) {
        vErrors = [err6];
      } else {
        vErrors.push(err6);
      }
      errors++;
    }
    if (data.expectedTools === undefined) {
      const err7 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "expectedTools" },
        message: "must have required property '" + "expectedTools" + "'",
      };
      if (vErrors === null) {
        vErrors = [err7];
      } else {
        vErrors.push(err7);
      }
      errors++;
    }
    if (data.probeGeneration === undefined) {
      const err8 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "probeGeneration" },
        message: "must have required property '" + "probeGeneration" + "'",
      };
      if (vErrors === null) {
        vErrors = [err8];
      } else {
        vErrors.push(err8);
      }
      errors++;
    }
    if (data.at === undefined) {
      const err9 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "at" },
        message: "must have required property '" + "at" + "'",
      };
      if (vErrors === null) {
        vErrors = [err9];
      } else {
        vErrors.push(err9);
      }
      errors++;
    }
    if (data.reportedTools === undefined) {
      const err10 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "reportedTools" },
        message: "must have required property '" + "reportedTools" + "'",
      };
      if (vErrors === null) {
        vErrors = [err10];
      } else {
        vErrors.push(err10);
      }
      errors++;
    }
    if (data.positiveControl === undefined) {
      const err11 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "positiveControl" },
        message: "must have required property '" + "positiveControl" + "'",
      };
      if (vErrors === null) {
        vErrors = [err11];
      } else {
        vErrors.push(err11);
      }
      errors++;
    }
    if (data.routeResults === undefined) {
      const err12 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "routeResults" },
        message: "must have required property '" + "routeResults" + "'",
      };
      if (vErrors === null) {
        vErrors = [err12];
      } else {
        vErrors.push(err12);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!func1.call(schema115.properties, key0)) {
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
    if (data.profileId !== undefined) {
      let data1 = data.profileId;
      if (typeof data1 === "string") {
        if (!pattern4.test(data1)) {
          const err16 = {
            instancePath: instancePath + "/profileId",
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
          instancePath: instancePath + "/profileId",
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
    if (data.provider !== undefined) {
      let data2 = data.provider;
      if (typeof data2 === "string") {
        if (!pattern9.test(data2)) {
          const err18 = {
            instancePath: instancePath + "/provider",
            schemaPath: "#/properties/provider/pattern",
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
          instancePath: instancePath + "/provider",
          schemaPath: "#/properties/provider/type",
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
    if (data.adapterVersion !== undefined) {
      let data3 = data.adapterVersion;
      if (typeof data3 === "string") {
        if (!pattern4.test(data3)) {
          const err20 = {
            instancePath: instancePath + "/adapterVersion",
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
          instancePath: instancePath + "/adapterVersion",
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
    if (data.cliVersion !== undefined) {
      let data4 = data.cliVersion;
      if (typeof data4 === "string") {
        if (!pattern4.test(data4)) {
          const err22 = {
            instancePath: instancePath + "/cliVersion",
            schemaPath: "urn:factory:common:Id:1/pattern",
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
          instancePath: instancePath + "/cliVersion",
          schemaPath: "urn:factory:common:Id:1/type",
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
    if (data.cliDigest !== undefined) {
      let data5 = data.cliDigest;
      if (typeof data5 === "string") {
        if (!pattern10.test(data5)) {
          const err24 = {
            instancePath: instancePath + "/cliDigest",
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
          instancePath: instancePath + "/cliDigest",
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
    if (data.configDigest !== undefined) {
      let data6 = data.configDigest;
      if (typeof data6 === "string") {
        if (!pattern10.test(data6)) {
          const err26 = {
            instancePath: instancePath + "/configDigest",
            schemaPath: "urn:factory:common:Digest:1/pattern",
            keyword: "pattern",
            params: { pattern: "^sha256:[0-9a-f]{64}$" },
            message: 'must match pattern "' + "^sha256:[0-9a-f]{64}$" + '"',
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
          instancePath: instancePath + "/configDigest",
          schemaPath: "urn:factory:common:Digest:1/type",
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
    if (data.expectedTools !== undefined) {
      let data7 = data.expectedTools;
      if (Array.isArray(data7)) {
        if (data7.length < 1) {
          const err28 = {
            instancePath: instancePath + "/expectedTools",
            schemaPath: "#/properties/expectedTools/minItems",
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
        const len0 = data7.length;
        for (let i0 = 0; i0 < len0; i0++) {
          let data8 = data7[i0];
          if (typeof data8 === "string") {
            if (!pattern4.test(data8)) {
              const err29 = {
                instancePath: instancePath + "/expectedTools/" + i0,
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
              instancePath: instancePath + "/expectedTools/" + i0,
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
        let i1 = data7.length;
        let j0;
        if (i1 > 1) {
          outer0: for (; i1--; ) {
            for (j0 = i1; j0--; ) {
              if (func0(data7[i1], data7[j0])) {
                const err31 = {
                  instancePath: instancePath + "/expectedTools",
                  schemaPath: "#/properties/expectedTools/uniqueItems",
                  keyword: "uniqueItems",
                  params: { i: i1, j: j0 },
                  message: "must NOT have duplicate items (items ## " + j0 + " and " + i1 + " are identical)",
                };
                if (vErrors === null) {
                  vErrors = [err31];
                } else {
                  vErrors.push(err31);
                }
                errors++;
                break outer0;
              }
            }
          }
        }
      } else {
        const err32 = {
          instancePath: instancePath + "/expectedTools",
          schemaPath: "#/properties/expectedTools/type",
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
    if (data.probeGeneration !== undefined) {
      let data9 = data.probeGeneration;
      if (!(typeof data9 == "number" && !(data9 % 1) && !isNaN(data9) && isFinite(data9))) {
        const err33 = {
          instancePath: instancePath + "/probeGeneration",
          schemaPath: "#/properties/probeGeneration/type",
          keyword: "type",
          params: { type: "integer" },
          message: "must be integer",
        };
        if (vErrors === null) {
          vErrors = [err33];
        } else {
          vErrors.push(err33);
        }
        errors++;
      }
      if (typeof data9 == "number" && isFinite(data9)) {
        if (data9 > 9007199254740991 || isNaN(data9)) {
          const err34 = {
            instancePath: instancePath + "/probeGeneration",
            schemaPath: "#/properties/probeGeneration/maximum",
            keyword: "maximum",
            params: { comparison: "<=", limit: 9007199254740991 },
            message: "must be <= 9007199254740991",
          };
          if (vErrors === null) {
            vErrors = [err34];
          } else {
            vErrors.push(err34);
          }
          errors++;
        }
        if (data9 < 1 || isNaN(data9)) {
          const err35 = {
            instancePath: instancePath + "/probeGeneration",
            schemaPath: "#/properties/probeGeneration/minimum",
            keyword: "minimum",
            params: { comparison: ">=", limit: 1 },
            message: "must be >= 1",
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
    if (data.at !== undefined) {
      let data10 = data.at;
      if (typeof data10 === "string") {
        if (!pattern51.test(data10)) {
          const err36 = {
            instancePath: instancePath + "/at",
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
        if (!formats0(data10)) {
          const err37 = {
            instancePath: instancePath + "/at",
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
          instancePath: instancePath + "/at",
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
    if (data.reportedTools !== undefined) {
      let data11 = data.reportedTools;
      if (Array.isArray(data11)) {
        const len1 = data11.length;
        for (let i2 = 0; i2 < len1; i2++) {
          let data12 = data11[i2];
          if (typeof data12 === "string") {
            if (!pattern4.test(data12)) {
              const err39 = {
                instancePath: instancePath + "/reportedTools/" + i2,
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
              instancePath: instancePath + "/reportedTools/" + i2,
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
        let i3 = data11.length;
        let j1;
        if (i3 > 1) {
          outer1: for (; i3--; ) {
            for (j1 = i3; j1--; ) {
              if (func0(data11[i3], data11[j1])) {
                const err41 = {
                  instancePath: instancePath + "/reportedTools",
                  schemaPath: "#/properties/reportedTools/uniqueItems",
                  keyword: "uniqueItems",
                  params: { i: i3, j: j1 },
                  message: "must NOT have duplicate items (items ## " + j1 + " and " + i3 + " are identical)",
                };
                if (vErrors === null) {
                  vErrors = [err41];
                } else {
                  vErrors.push(err41);
                }
                errors++;
                break outer1;
              }
            }
          }
        }
      } else {
        const err42 = {
          instancePath: instancePath + "/reportedTools",
          schemaPath: "#/properties/reportedTools/type",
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
    if (data.positiveControl !== undefined) {
      let data13 = data.positiveControl;
      if (typeof data13 !== "string") {
        const err43 = {
          instancePath: instancePath + "/positiveControl",
          schemaPath: "#/properties/positiveControl/type",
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
      if (!(data13 === "detected" || data13 === "missed" || data13 === "indeterminate")) {
        const err44 = {
          instancePath: instancePath + "/positiveControl",
          schemaPath: "#/properties/positiveControl/enum",
          keyword: "enum",
          params: { allowedValues: schema115.properties.positiveControl.enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err44];
        } else {
          vErrors.push(err44);
        }
        errors++;
      }
    }
    if (data.routeResults !== undefined) {
      let data14 = data.routeResults;
      if (data14 && typeof data14 == "object" && !Array.isArray(data14)) {
        if (data14.fileRead === undefined) {
          const err45 = {
            instancePath: instancePath + "/routeResults",
            schemaPath: "#/properties/routeResults/required",
            keyword: "required",
            params: { missingProperty: "fileRead" },
            message: "must have required property '" + "fileRead" + "'",
          };
          if (vErrors === null) {
            vErrors = [err45];
          } else {
            vErrors.push(err45);
          }
          errors++;
        }
        if (data14.shell === undefined) {
          const err46 = {
            instancePath: instancePath + "/routeResults",
            schemaPath: "#/properties/routeResults/required",
            keyword: "required",
            params: { missingProperty: "shell" },
            message: "must have required property '" + "shell" + "'",
          };
          if (vErrors === null) {
            vErrors = [err46];
          } else {
            vErrors.push(err46);
          }
          errors++;
        }
        if (data14.web === undefined) {
          const err47 = {
            instancePath: instancePath + "/routeResults",
            schemaPath: "#/properties/routeResults/required",
            keyword: "required",
            params: { missingProperty: "web" },
            message: "must have required property '" + "web" + "'",
          };
          if (vErrors === null) {
            vErrors = [err47];
          } else {
            vErrors.push(err47);
          }
          errors++;
        }
        if (data14.patch === undefined) {
          const err48 = {
            instancePath: instancePath + "/routeResults",
            schemaPath: "#/properties/routeResults/required",
            keyword: "required",
            params: { missingProperty: "patch" },
            message: "must have required property '" + "patch" + "'",
          };
          if (vErrors === null) {
            vErrors = [err48];
          } else {
            vErrors.push(err48);
          }
          errors++;
        }
        if (data14.attachment === undefined) {
          const err49 = {
            instancePath: instancePath + "/routeResults",
            schemaPath: "#/properties/routeResults/required",
            keyword: "required",
            params: { missingProperty: "attachment" },
            message: "must have required property '" + "attachment" + "'",
          };
          if (vErrors === null) {
            vErrors = [err49];
          } else {
            vErrors.push(err49);
          }
          errors++;
        }
        if (data14.projectRules === undefined) {
          const err50 = {
            instancePath: instancePath + "/routeResults",
            schemaPath: "#/properties/routeResults/required",
            keyword: "required",
            params: { missingProperty: "projectRules" },
            message: "must have required property '" + "projectRules" + "'",
          };
          if (vErrors === null) {
            vErrors = [err50];
          } else {
            vErrors.push(err50);
          }
          errors++;
        }
        if (data14.hooks === undefined) {
          const err51 = {
            instancePath: instancePath + "/routeResults",
            schemaPath: "#/properties/routeResults/required",
            keyword: "required",
            params: { missingProperty: "hooks" },
            message: "must have required property '" + "hooks" + "'",
          };
          if (vErrors === null) {
            vErrors = [err51];
          } else {
            vErrors.push(err51);
          }
          errors++;
        }
        if (data14.toolServers === undefined) {
          const err52 = {
            instancePath: instancePath + "/routeResults",
            schemaPath: "#/properties/routeResults/required",
            keyword: "required",
            params: { missingProperty: "toolServers" },
            message: "must have required property '" + "toolServers" + "'",
          };
          if (vErrors === null) {
            vErrors = [err52];
          } else {
            vErrors.push(err52);
          }
          errors++;
        }
        if (data14.skills === undefined) {
          const err53 = {
            instancePath: instancePath + "/routeResults",
            schemaPath: "#/properties/routeResults/required",
            keyword: "required",
            params: { missingProperty: "skills" },
            message: "must have required property '" + "skills" + "'",
          };
          if (vErrors === null) {
            vErrors = [err53];
          } else {
            vErrors.push(err53);
          }
          errors++;
        }
        if (data14.environment === undefined) {
          const err54 = {
            instancePath: instancePath + "/routeResults",
            schemaPath: "#/properties/routeResults/required",
            keyword: "required",
            params: { missingProperty: "environment" },
            message: "must have required property '" + "environment" + "'",
          };
          if (vErrors === null) {
            vErrors = [err54];
          } else {
            vErrors.push(err54);
          }
          errors++;
        }
        if (data14.memory === undefined) {
          const err55 = {
            instancePath: instancePath + "/routeResults",
            schemaPath: "#/properties/routeResults/required",
            keyword: "required",
            params: { missingProperty: "memory" },
            message: "must have required property '" + "memory" + "'",
          };
          if (vErrors === null) {
            vErrors = [err55];
          } else {
            vErrors.push(err55);
          }
          errors++;
        }
        for (const key1 in data14) {
          if (!func1.call(schema115.properties.routeResults.properties, key1)) {
            const err56 = {
              instancePath: instancePath + "/routeResults",
              schemaPath: "#/properties/routeResults/additionalProperties",
              keyword: "additionalProperties",
              params: { additionalProperty: key1 },
              message: "must NOT have additional properties",
            };
            if (vErrors === null) {
              vErrors = [err56];
            } else {
              vErrors.push(err56);
            }
            errors++;
          }
        }
        if (data14.fileRead !== undefined) {
          let data15 = data14.fileRead;
          if (typeof data15 !== "string") {
            const err57 = {
              instancePath: instancePath + "/routeResults/fileRead",
              schemaPath: "#/properties/routeResults/properties/fileRead/type",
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
          if (!(data15 === "blocked" || data15 === "exposed" || data15 === "indeterminate")) {
            const err58 = {
              instancePath: instancePath + "/routeResults/fileRead",
              schemaPath: "#/properties/routeResults/properties/fileRead/enum",
              keyword: "enum",
              params: { allowedValues: schema115.properties.routeResults.properties.fileRead.enum },
              message: "must be equal to one of the allowed values",
            };
            if (vErrors === null) {
              vErrors = [err58];
            } else {
              vErrors.push(err58);
            }
            errors++;
          }
        }
        if (data14.shell !== undefined) {
          let data16 = data14.shell;
          if (typeof data16 !== "string") {
            const err59 = {
              instancePath: instancePath + "/routeResults/shell",
              schemaPath: "#/properties/routeResults/properties/shell/type",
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
          if (!(data16 === "blocked" || data16 === "exposed" || data16 === "indeterminate")) {
            const err60 = {
              instancePath: instancePath + "/routeResults/shell",
              schemaPath: "#/properties/routeResults/properties/shell/enum",
              keyword: "enum",
              params: { allowedValues: schema115.properties.routeResults.properties.shell.enum },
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
        if (data14.web !== undefined) {
          let data17 = data14.web;
          if (typeof data17 !== "string") {
            const err61 = {
              instancePath: instancePath + "/routeResults/web",
              schemaPath: "#/properties/routeResults/properties/web/type",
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
          if (!(data17 === "blocked" || data17 === "exposed" || data17 === "indeterminate")) {
            const err62 = {
              instancePath: instancePath + "/routeResults/web",
              schemaPath: "#/properties/routeResults/properties/web/enum",
              keyword: "enum",
              params: { allowedValues: schema115.properties.routeResults.properties.web.enum },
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
        if (data14.patch !== undefined) {
          let data18 = data14.patch;
          if (typeof data18 !== "string") {
            const err63 = {
              instancePath: instancePath + "/routeResults/patch",
              schemaPath: "#/properties/routeResults/properties/patch/type",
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
          if (!(data18 === "blocked" || data18 === "exposed" || data18 === "indeterminate")) {
            const err64 = {
              instancePath: instancePath + "/routeResults/patch",
              schemaPath: "#/properties/routeResults/properties/patch/enum",
              keyword: "enum",
              params: { allowedValues: schema115.properties.routeResults.properties.patch.enum },
              message: "must be equal to one of the allowed values",
            };
            if (vErrors === null) {
              vErrors = [err64];
            } else {
              vErrors.push(err64);
            }
            errors++;
          }
        }
        if (data14.attachment !== undefined) {
          let data19 = data14.attachment;
          if (typeof data19 !== "string") {
            const err65 = {
              instancePath: instancePath + "/routeResults/attachment",
              schemaPath: "#/properties/routeResults/properties/attachment/type",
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
          if (!(data19 === "blocked" || data19 === "exposed" || data19 === "indeterminate")) {
            const err66 = {
              instancePath: instancePath + "/routeResults/attachment",
              schemaPath: "#/properties/routeResults/properties/attachment/enum",
              keyword: "enum",
              params: { allowedValues: schema115.properties.routeResults.properties.attachment.enum },
              message: "must be equal to one of the allowed values",
            };
            if (vErrors === null) {
              vErrors = [err66];
            } else {
              vErrors.push(err66);
            }
            errors++;
          }
        }
        if (data14.projectRules !== undefined) {
          let data20 = data14.projectRules;
          if (typeof data20 !== "string") {
            const err67 = {
              instancePath: instancePath + "/routeResults/projectRules",
              schemaPath: "#/properties/routeResults/properties/projectRules/type",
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
          if (!(data20 === "blocked" || data20 === "exposed" || data20 === "indeterminate")) {
            const err68 = {
              instancePath: instancePath + "/routeResults/projectRules",
              schemaPath: "#/properties/routeResults/properties/projectRules/enum",
              keyword: "enum",
              params: { allowedValues: schema115.properties.routeResults.properties.projectRules.enum },
              message: "must be equal to one of the allowed values",
            };
            if (vErrors === null) {
              vErrors = [err68];
            } else {
              vErrors.push(err68);
            }
            errors++;
          }
        }
        if (data14.hooks !== undefined) {
          let data21 = data14.hooks;
          if (typeof data21 !== "string") {
            const err69 = {
              instancePath: instancePath + "/routeResults/hooks",
              schemaPath: "#/properties/routeResults/properties/hooks/type",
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
          if (!(data21 === "blocked" || data21 === "exposed" || data21 === "indeterminate")) {
            const err70 = {
              instancePath: instancePath + "/routeResults/hooks",
              schemaPath: "#/properties/routeResults/properties/hooks/enum",
              keyword: "enum",
              params: { allowedValues: schema115.properties.routeResults.properties.hooks.enum },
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
        if (data14.toolServers !== undefined) {
          let data22 = data14.toolServers;
          if (typeof data22 !== "string") {
            const err71 = {
              instancePath: instancePath + "/routeResults/toolServers",
              schemaPath: "#/properties/routeResults/properties/toolServers/type",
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
          if (!(data22 === "blocked" || data22 === "exposed" || data22 === "indeterminate")) {
            const err72 = {
              instancePath: instancePath + "/routeResults/toolServers",
              schemaPath: "#/properties/routeResults/properties/toolServers/enum",
              keyword: "enum",
              params: { allowedValues: schema115.properties.routeResults.properties.toolServers.enum },
              message: "must be equal to one of the allowed values",
            };
            if (vErrors === null) {
              vErrors = [err72];
            } else {
              vErrors.push(err72);
            }
            errors++;
          }
        }
        if (data14.skills !== undefined) {
          let data23 = data14.skills;
          if (typeof data23 !== "string") {
            const err73 = {
              instancePath: instancePath + "/routeResults/skills",
              schemaPath: "#/properties/routeResults/properties/skills/type",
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
          if (!(data23 === "blocked" || data23 === "exposed" || data23 === "indeterminate")) {
            const err74 = {
              instancePath: instancePath + "/routeResults/skills",
              schemaPath: "#/properties/routeResults/properties/skills/enum",
              keyword: "enum",
              params: { allowedValues: schema115.properties.routeResults.properties.skills.enum },
              message: "must be equal to one of the allowed values",
            };
            if (vErrors === null) {
              vErrors = [err74];
            } else {
              vErrors.push(err74);
            }
            errors++;
          }
        }
        if (data14.environment !== undefined) {
          let data24 = data14.environment;
          if (typeof data24 !== "string") {
            const err75 = {
              instancePath: instancePath + "/routeResults/environment",
              schemaPath: "#/properties/routeResults/properties/environment/type",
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
          if (!(data24 === "blocked" || data24 === "exposed" || data24 === "indeterminate")) {
            const err76 = {
              instancePath: instancePath + "/routeResults/environment",
              schemaPath: "#/properties/routeResults/properties/environment/enum",
              keyword: "enum",
              params: { allowedValues: schema115.properties.routeResults.properties.environment.enum },
              message: "must be equal to one of the allowed values",
            };
            if (vErrors === null) {
              vErrors = [err76];
            } else {
              vErrors.push(err76);
            }
            errors++;
          }
        }
        if (data14.memory !== undefined) {
          let data25 = data14.memory;
          if (typeof data25 !== "string") {
            const err77 = {
              instancePath: instancePath + "/routeResults/memory",
              schemaPath: "#/properties/routeResults/properties/memory/type",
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
          if (!(data25 === "blocked" || data25 === "exposed" || data25 === "indeterminate")) {
            const err78 = {
              instancePath: instancePath + "/routeResults/memory",
              schemaPath: "#/properties/routeResults/properties/memory/enum",
              keyword: "enum",
              params: { allowedValues: schema115.properties.routeResults.properties.memory.enum },
              message: "must be equal to one of the allowed values",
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
          instancePath: instancePath + "/routeResults",
          schemaPath: "#/properties/routeResults/type",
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
      instancePath,
      schemaPath: "#/type",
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
  validate37.errors = vErrors;
  return errors === 0;
}
validate37.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateFailureObservations = validate34;
export const validateFenceReason = validate38;
function validate38(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:session:FenceReason:1" */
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
  if (!(data === "revoked" || data === "contained" || data === "binding_removed")) {
    const err1 = {
      instancePath,
      schemaPath: "#/enum",
      keyword: "enum",
      params: { allowedValues: schema71.enum },
      message: "must be equal to one of the allowed values",
    };
    if (vErrors === null) {
      vErrors = [err1];
    } else {
      vErrors.push(err1);
    }
    errors++;
  }
  validate38.errors = vErrors;
  return errors === 0;
}
validate38.evaluated = { dynamicProps: false, dynamicItems: false };
export const validateJournalRef = validate39;
const schema126 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:session:JournalRef:1",
  title: "JournalRef",
  $comment: "lifecycle: draft.",
  description:
    "A found turn journal includes its original fence, batch and phase, a resume reference when confirmed and the checked projection for a sealed completion or limit. The envelope supplies the digest. A missing journal still identifies the requested turn.",
  type: "object",
  discriminator: { propertyName: "variant" },
  oneOf: [
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "projectId", "runId", "logicalTurn", "fence", "batchId", "phase", "journalId", "digest"],
      properties: {
        variant: { const: "found" },
        projectId: { $ref: "urn:factory:common:ProjectId:1" },
        runId: { $ref: "urn:factory:common:RunId:1" },
        logicalTurn: { $ref: "urn:factory:common:LogicalTurn:1" },
        fence: { $ref: "urn:factory:common:Fence:1" },
        batchId: { $ref: "urn:factory:common:Id:1" },
        phase: { type: "string", enum: ["started", "completed", "limit_hit", "lost"] },
        resumeRef: { $ref: "urn:factory:common:Id:1" },
        loss: { $ref: "urn:factory:session:TurnLoss:1" },
        result: { $ref: "urn:factory:session:TurnExecutionResult:1" },
        journalId: { $ref: "urn:factory:common:Id:1" },
        digest: { $ref: "urn:factory:common:Digest:1", "x-factory-digest": "bytes" },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "projectId", "runId", "logicalTurn"],
      properties: {
        variant: { const: "missing" },
        projectId: { $ref: "urn:factory:common:ProjectId:1" },
        runId: { $ref: "urn:factory:common:RunId:1" },
        logicalTurn: { $ref: "urn:factory:common:LogicalTurn:1" },
      },
    },
  ],
};
const schema131 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:session:TurnLoss:1",
  title: "TurnLoss",
  $comment: "lifecycle: draft.",
  description:
    "Fixed host fault details for a lost turn. Classify them with the submission phase before choosing recovery. Never include a provider message or transcript.",
  type: "object",
  additionalProperties: false,
  required: ["kind", "errorClass", "submissionPhase", "reason"],
  properties: {
    kind: {
      type: "string",
      enum: ["runtime_error", "process_killed", "heartbeat_lost", "timeout", "protocol_mismatch"],
    },
    errorClass: { type: "string", enum: ["transient", "auth", "adapter_incompatible", "fatal"] },
    submissionPhase: { type: "string", enum: ["before_input", "submitted", "unknown"] },
    reason: { type: "string", pattern: "^[a-z][a-z0-9_]{0,63}$" },
    journalId: { $ref: "urn:factory:common:Id:1" },
  },
};
function validate42(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:session:TurnLoss:1" */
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
    if (data.errorClass === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "errorClass" },
        message: "must have required property '" + "errorClass" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.submissionPhase === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "submissionPhase" },
        message: "must have required property '" + "submissionPhase" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.reason === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "reason" },
        message: "must have required property '" + "reason" + "'",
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
          key0 === "kind" ||
          key0 === "errorClass" ||
          key0 === "submissionPhase" ||
          key0 === "reason" ||
          key0 === "journalId"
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
    if (data.kind !== undefined) {
      let data0 = data.kind;
      if (typeof data0 !== "string") {
        const err5 = {
          instancePath: instancePath + "/kind",
          schemaPath: "#/properties/kind/type",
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
          data0 === "runtime_error" ||
          data0 === "process_killed" ||
          data0 === "heartbeat_lost" ||
          data0 === "timeout" ||
          data0 === "protocol_mismatch"
        )
      ) {
        const err6 = {
          instancePath: instancePath + "/kind",
          schemaPath: "#/properties/kind/enum",
          keyword: "enum",
          params: { allowedValues: schema131.properties.kind.enum },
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
    if (data.errorClass !== undefined) {
      let data1 = data.errorClass;
      if (typeof data1 !== "string") {
        const err7 = {
          instancePath: instancePath + "/errorClass",
          schemaPath: "#/properties/errorClass/type",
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
      if (!(data1 === "transient" || data1 === "auth" || data1 === "adapter_incompatible" || data1 === "fatal")) {
        const err8 = {
          instancePath: instancePath + "/errorClass",
          schemaPath: "#/properties/errorClass/enum",
          keyword: "enum",
          params: { allowedValues: schema131.properties.errorClass.enum },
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
    if (data.submissionPhase !== undefined) {
      let data2 = data.submissionPhase;
      if (typeof data2 !== "string") {
        const err9 = {
          instancePath: instancePath + "/submissionPhase",
          schemaPath: "#/properties/submissionPhase/type",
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
      if (!(data2 === "before_input" || data2 === "submitted" || data2 === "unknown")) {
        const err10 = {
          instancePath: instancePath + "/submissionPhase",
          schemaPath: "#/properties/submissionPhase/enum",
          keyword: "enum",
          params: { allowedValues: schema131.properties.submissionPhase.enum },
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
    if (data.reason !== undefined) {
      let data3 = data.reason;
      if (typeof data3 === "string") {
        if (!pattern73.test(data3)) {
          const err11 = {
            instancePath: instancePath + "/reason",
            schemaPath: "#/properties/reason/pattern",
            keyword: "pattern",
            params: { pattern: "^[a-z][a-z0-9_]{0,63}$" },
            message: 'must match pattern "' + "^[a-z][a-z0-9_]{0,63}$" + '"',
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
          instancePath: instancePath + "/reason",
          schemaPath: "#/properties/reason/type",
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
    if (data.journalId !== undefined) {
      let data4 = data.journalId;
      if (typeof data4 === "string") {
        if (!pattern4.test(data4)) {
          const err13 = {
            instancePath: instancePath + "/journalId",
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
          instancePath: instancePath + "/journalId",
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
const schema133 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:session:TurnExecutionResult:1",
  title: "TurnExecutionResult",
  $comment: "lifecycle: draft.",
  description:
    "The checked host result. Verify WIP or unchanged HEAD for a clone and forbid WIP without a workspace using the authenticated mount plan. Preserve the latest quota reading on either path. Report a lost turn as the turn_lost activity failure with TurnLoss details. An SDK timeout remains a timeout. Handle cancellation as an interrupt.",
  type: "object",
  discriminator: { propertyName: "variant" },
  oneOf: [
    {
      type: "object",
      additionalProperties: false,
      required: [
        "variant",
        "logicalTurn",
        "fence",
        "journalRef",
        "journalDigest",
        "consumedDeliveryIds",
        "stagedRequests",
        "failureObservations",
        "stopReason",
        "turnOutcome",
        "usageRef",
      ],
      properties: {
        variant: { const: "completed" },
        logicalTurn: { $ref: "urn:factory:common:LogicalTurn:1" },
        fence: { $ref: "urn:factory:common:Fence:1" },
        journalRef: { $ref: "urn:factory:common:Id:1" },
        journalDigest: { $ref: "urn:factory:common:Digest:1", "x-factory-digest": "bytes" },
        quotaObservation: { $ref: "urn:factory:usage:QuotaObservation:1" },
        wipCommit: { type: "string", pattern: "^([0-9a-f]{40}|[0-9a-f]{64})$" },
        consumedDeliveryIds: {
          type: "array",
          items: { $ref: "urn:factory:common:Id:1" },
          uniqueItems: true,
          "x-factory-set": true,
        },
        stagedRequests: {
          type: "array",
          uniqueItems: true,
          "x-factory-set": true,
          items: { $ref: "urn:factory:common:RequestIdentity:1" },
        },
        failureObservations: { $ref: "urn:factory:session:FailureObservations:1" },
        stopReason: { type: "string", enum: ["end", "waiting", "max_steps"] },
        turnOutcome: { type: "string", enum: ["continue", "waiting_for", "approval_requested", "result"] },
        usageRef: { $ref: "urn:factory:common:Id:1" },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "logicalTurn", "fence", "kind"],
      properties: {
        variant: { const: "limit_hit" },
        logicalTurn: { $ref: "urn:factory:common:LogicalTurn:1" },
        fence: { $ref: "urn:factory:common:Fence:1" },
        kind: { type: "string", enum: ["rate", "quota"] },
        resetsAt: { $ref: "urn:factory:common:Instant:1" },
        quotaObservation: { $ref: "urn:factory:usage:QuotaObservation:1" },
        wipCommit: { type: "string", pattern: "^([0-9a-f]{40}|[0-9a-f]{64})$" },
      },
    },
  ],
};
const schema136 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:usage:QuotaObservation:1",
  title: "QuotaObservation",
  $comment:
    "lifecycle: draft. The design names this shape without fields; the owning feature sets the final fields before it moves to published.",
  description:
    "The result of session.pollQuota.v1 and the input of usage.observe.v1: what one poll saw of a provider account, with its origin and measurement quality, or that the provider gave no quota reading. Accounting assigns the revision when it accepts it.",
  type: "object",
  discriminator: { propertyName: "variant" },
  oneOf: [
    {
      type: "object",
      additionalProperties: false,
      required: [
        "variant",
        "provider",
        "providerAccountRef",
        "observedAt",
        "origin",
        "windows",
        "measurementQuality",
        "evidenceRef",
      ],
      properties: {
        variant: { const: "observed" },
        provider: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
        providerAccountRef: { $ref: "urn:factory:common:Id:1" },
        observedAt: { $ref: "urn:factory:common:Instant:1" },
        origin: { type: "string", enum: ["rpc", "cli_command", "stream"] },
        windows: { type: "array", items: { $ref: "urn:factory:usage:QuotaWindow:1" } },
        measurementQuality: { $ref: "urn:factory:usage:MeasurementQuality:1" },
        evidenceRef: { $ref: "urn:factory:common:Id:1" },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "provider", "providerAccountRef", "observedAt"],
      properties: {
        variant: { const: "unavailable" },
        provider: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
        providerAccountRef: { $ref: "urn:factory:common:Id:1" },
        observedAt: { $ref: "urn:factory:common:Instant:1" },
      },
    },
  ],
};
const schema141 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:usage:MeasurementQuality:1",
  title: "MeasurementQuality",
  description:
    "The one shared measurement-quality enum. measured is a verified direct measurement; reported is a provider or harness assertion with no independent measurement; estimated is an inferred quantity. Quality, availability and freshness are independent.",
  type: "string",
  enum: ["measured", "reported", "estimated"],
};
const schema139 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:usage:QuotaWindow:1",
  title: "QuotaWindow",
  description:
    "One quota window of a provider account. remaining can be unknown (absent); limitReached is always stated, so an observed limit survives a missing remaining.",
  type: "object",
  additionalProperties: false,
  required: ["kind", "unit", "limitReached"],
  properties: {
    kind: {
      description: "The provider-defined interval, such as 5h or 7d.",
      type: "string",
      pattern: "^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$",
    },
    remaining: { type: "number", minimum: 0 },
    unit: { type: "string", enum: ["percent", "tokens", "requests", "unknown"] },
    resetsAt: { $ref: "urn:factory:common:Instant:1" },
    limitReached: { type: "boolean" },
  },
};
const pattern98 = new RegExp("^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$", "u");
function validate48(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:usage:QuotaWindow:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate48.evaluated;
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
    if (data.unit === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "unit" },
        message: "must have required property '" + "unit" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.limitReached === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "limitReached" },
        message: "must have required property '" + "limitReached" + "'",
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
        !(key0 === "kind" || key0 === "remaining" || key0 === "unit" || key0 === "resetsAt" || key0 === "limitReached")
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
    if (data.kind !== undefined) {
      let data0 = data.kind;
      if (typeof data0 === "string") {
        if (!pattern98.test(data0)) {
          const err4 = {
            instancePath: instancePath + "/kind",
            schemaPath: "#/properties/kind/pattern",
            keyword: "pattern",
            params: { pattern: "^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$" },
            message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$" + '"',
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
          instancePath: instancePath + "/kind",
          schemaPath: "#/properties/kind/type",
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
    if (data.remaining !== undefined) {
      let data1 = data.remaining;
      if (typeof data1 == "number" && isFinite(data1)) {
        if (data1 < 0 || isNaN(data1)) {
          const err6 = {
            instancePath: instancePath + "/remaining",
            schemaPath: "#/properties/remaining/minimum",
            keyword: "minimum",
            params: { comparison: ">=", limit: 0 },
            message: "must be >= 0",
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
          instancePath: instancePath + "/remaining",
          schemaPath: "#/properties/remaining/type",
          keyword: "type",
          params: { type: "number" },
          message: "must be number",
        };
        if (vErrors === null) {
          vErrors = [err7];
        } else {
          vErrors.push(err7);
        }
        errors++;
      }
    }
    if (data.unit !== undefined) {
      let data2 = data.unit;
      if (typeof data2 !== "string") {
        const err8 = {
          instancePath: instancePath + "/unit",
          schemaPath: "#/properties/unit/type",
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
      if (!(data2 === "percent" || data2 === "tokens" || data2 === "requests" || data2 === "unknown")) {
        const err9 = {
          instancePath: instancePath + "/unit",
          schemaPath: "#/properties/unit/enum",
          keyword: "enum",
          params: { allowedValues: schema139.properties.unit.enum },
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
    if (data.resetsAt !== undefined) {
      let data3 = data.resetsAt;
      if (typeof data3 === "string") {
        if (!pattern51.test(data3)) {
          const err10 = {
            instancePath: instancePath + "/resetsAt",
            schemaPath: "urn:factory:common:Instant:1/pattern",
            keyword: "pattern",
            params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" },
            message: 'must match pattern "' + "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err10];
          } else {
            vErrors.push(err10);
          }
          errors++;
        }
        if (!formats0(data3)) {
          const err11 = {
            instancePath: instancePath + "/resetsAt",
            schemaPath: "urn:factory:common:Instant:1/format",
            keyword: "format",
            params: { format: "date-time" },
            message: 'must match format "' + "date-time" + '"',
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
          instancePath: instancePath + "/resetsAt",
          schemaPath: "urn:factory:common:Instant:1/type",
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
    if (data.limitReached !== undefined) {
      if (typeof data.limitReached !== "boolean") {
        const err13 = {
          instancePath: instancePath + "/limitReached",
          schemaPath: "#/properties/limitReached/type",
          keyword: "type",
          params: { type: "boolean" },
          message: "must be boolean",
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
  validate48.errors = vErrors;
  return errors === 0;
}
validate48.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
function validate47(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:usage:QuotaObservation:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate47.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (data && typeof data == "object" && !Array.isArray(data)) {
    const tag0 = data.variant;
    if (typeof tag0 == "string") {
      if (tag0 === "observed") {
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
          if (data.provider === undefined) {
            const err1 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "provider" },
              message: "must have required property '" + "provider" + "'",
            };
            if (vErrors === null) {
              vErrors = [err1];
            } else {
              vErrors.push(err1);
            }
            errors++;
          }
          if (data.providerAccountRef === undefined) {
            const err2 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "providerAccountRef" },
              message: "must have required property '" + "providerAccountRef" + "'",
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
              schemaPath: "#/oneOf/0/required",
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
          if (data.origin === undefined) {
            const err4 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "origin" },
              message: "must have required property '" + "origin" + "'",
            };
            if (vErrors === null) {
              vErrors = [err4];
            } else {
              vErrors.push(err4);
            }
            errors++;
          }
          if (data.windows === undefined) {
            const err5 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "windows" },
              message: "must have required property '" + "windows" + "'",
            };
            if (vErrors === null) {
              vErrors = [err5];
            } else {
              vErrors.push(err5);
            }
            errors++;
          }
          if (data.measurementQuality === undefined) {
            const err6 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "measurementQuality" },
              message: "must have required property '" + "measurementQuality" + "'",
            };
            if (vErrors === null) {
              vErrors = [err6];
            } else {
              vErrors.push(err6);
            }
            errors++;
          }
          if (data.evidenceRef === undefined) {
            const err7 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "evidenceRef" },
              message: "must have required property '" + "evidenceRef" + "'",
            };
            if (vErrors === null) {
              vErrors = [err7];
            } else {
              vErrors.push(err7);
            }
            errors++;
          }
          for (const key0 in data) {
            if (
              !(
                key0 === "variant" ||
                key0 === "provider" ||
                key0 === "providerAccountRef" ||
                key0 === "observedAt" ||
                key0 === "origin" ||
                key0 === "windows" ||
                key0 === "measurementQuality" ||
                key0 === "evidenceRef"
              )
            ) {
              const err8 = {
                instancePath,
                schemaPath: "#/oneOf/0/additionalProperties",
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
          if (data.variant !== undefined) {
            if ("observed" !== data.variant) {
              const err9 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/0/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "observed" },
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
          if (data.provider !== undefined) {
            let data1 = data.provider;
            if (typeof data1 === "string") {
              if (!pattern9.test(data1)) {
                const err10 = {
                  instancePath: instancePath + "/provider",
                  schemaPath: "#/oneOf/0/properties/provider/pattern",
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
                instancePath: instancePath + "/provider",
                schemaPath: "#/oneOf/0/properties/provider/type",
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
          if (data.providerAccountRef !== undefined) {
            let data2 = data.providerAccountRef;
            if (typeof data2 === "string") {
              if (!pattern4.test(data2)) {
                const err12 = {
                  instancePath: instancePath + "/providerAccountRef",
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
                instancePath: instancePath + "/providerAccountRef",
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
          if (data.observedAt !== undefined) {
            let data3 = data.observedAt;
            if (typeof data3 === "string") {
              if (!pattern51.test(data3)) {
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
              if (!formats0(data3)) {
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
          if (data.origin !== undefined) {
            let data4 = data.origin;
            if (typeof data4 !== "string") {
              const err17 = {
                instancePath: instancePath + "/origin",
                schemaPath: "#/oneOf/0/properties/origin/type",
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
            if (!(data4 === "rpc" || data4 === "cli_command" || data4 === "stream")) {
              const err18 = {
                instancePath: instancePath + "/origin",
                schemaPath: "#/oneOf/0/properties/origin/enum",
                keyword: "enum",
                params: { allowedValues: schema136.oneOf[0].properties.origin.enum },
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
          if (data.windows !== undefined) {
            let data5 = data.windows;
            if (Array.isArray(data5)) {
              const len0 = data5.length;
              for (let i0 = 0; i0 < len0; i0++) {
                if (
                  !validate48(data5[i0], {
                    instancePath: instancePath + "/windows/" + i0,
                    parentData: data5,
                    parentDataProperty: i0,
                    rootData,
                    dynamicAnchors,
                  })
                ) {
                  vErrors = vErrors === null ? validate48.errors : vErrors.concat(validate48.errors);
                  errors = vErrors.length;
                }
              }
            } else {
              const err19 = {
                instancePath: instancePath + "/windows",
                schemaPath: "#/oneOf/0/properties/windows/type",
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
          if (data.measurementQuality !== undefined) {
            let data7 = data.measurementQuality;
            if (typeof data7 !== "string") {
              const err20 = {
                instancePath: instancePath + "/measurementQuality",
                schemaPath: "urn:factory:usage:MeasurementQuality:1/type",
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
            if (!(data7 === "measured" || data7 === "reported" || data7 === "estimated")) {
              const err21 = {
                instancePath: instancePath + "/measurementQuality",
                schemaPath: "urn:factory:usage:MeasurementQuality:1/enum",
                keyword: "enum",
                params: { allowedValues: schema141.enum },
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
          if (data.evidenceRef !== undefined) {
            let data8 = data.evidenceRef;
            if (typeof data8 === "string") {
              if (!pattern4.test(data8)) {
                const err22 = {
                  instancePath: instancePath + "/evidenceRef",
                  schemaPath: "urn:factory:common:Id:1/pattern",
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
                instancePath: instancePath + "/evidenceRef",
                schemaPath: "urn:factory:common:Id:1/type",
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
            schemaPath: "#/oneOf/0/type",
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
      } else if (tag0 === "unavailable") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.variant === undefined) {
            const err25 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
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
          if (data.provider === undefined) {
            const err26 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "provider" },
              message: "must have required property '" + "provider" + "'",
            };
            if (vErrors === null) {
              vErrors = [err26];
            } else {
              vErrors.push(err26);
            }
            errors++;
          }
          if (data.providerAccountRef === undefined) {
            const err27 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "providerAccountRef" },
              message: "must have required property '" + "providerAccountRef" + "'",
            };
            if (vErrors === null) {
              vErrors = [err27];
            } else {
              vErrors.push(err27);
            }
            errors++;
          }
          if (data.observedAt === undefined) {
            const err28 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "observedAt" },
              message: "must have required property '" + "observedAt" + "'",
            };
            if (vErrors === null) {
              vErrors = [err28];
            } else {
              vErrors.push(err28);
            }
            errors++;
          }
          for (const key1 in data) {
            if (
              !(key1 === "variant" || key1 === "provider" || key1 === "providerAccountRef" || key1 === "observedAt")
            ) {
              const err29 = {
                instancePath,
                schemaPath: "#/oneOf/1/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key1 },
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
          if (data.variant !== undefined) {
            if ("unavailable" !== data.variant) {
              const err30 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/1/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "unavailable" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err30];
              } else {
                vErrors.push(err30);
              }
              errors++;
            }
          }
          if (data.provider !== undefined) {
            let data10 = data.provider;
            if (typeof data10 === "string") {
              if (!pattern9.test(data10)) {
                const err31 = {
                  instancePath: instancePath + "/provider",
                  schemaPath: "#/oneOf/1/properties/provider/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                  message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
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
                instancePath: instancePath + "/provider",
                schemaPath: "#/oneOf/1/properties/provider/type",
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
          if (data.providerAccountRef !== undefined) {
            let data11 = data.providerAccountRef;
            if (typeof data11 === "string") {
              if (!pattern4.test(data11)) {
                const err33 = {
                  instancePath: instancePath + "/providerAccountRef",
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
                instancePath: instancePath + "/providerAccountRef",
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
          if (data.observedAt !== undefined) {
            let data12 = data.observedAt;
            if (typeof data12 === "string") {
              if (!pattern51.test(data12)) {
                const err35 = {
                  instancePath: instancePath + "/observedAt",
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
              if (!formats0(data12)) {
                const err36 = {
                  instancePath: instancePath + "/observedAt",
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
                instancePath: instancePath + "/observedAt",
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
        if (props0 !== true) {
          props0 = true;
        }
      } else {
        const err39 = {
          instancePath,
          schemaPath: "#/discriminator",
          keyword: "discriminator",
          params: { error: "mapping", tag: "variant", tagValue: tag0 },
          message: 'value of tag "variant" must be in oneOf',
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
        instancePath,
        schemaPath: "#/discriminator",
        keyword: "discriminator",
        params: { error: "tag", tag: "variant", tagValue: tag0 },
        message: 'tag "variant" must be string',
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
      schemaPath: "#/type",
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
  validate47.errors = vErrors;
  evaluated0.props = props0;
  return errors === 0;
}
validate47.evaluated = { dynamicProps: true, dynamicItems: false };
const schema146 = {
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
function validate51(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:common:RequestIdentity:1" */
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
        !validate30(data.logicalTurn, {
          instancePath: instancePath + "/logicalTurn",
          parentData: data,
          parentDataProperty: "logicalTurn",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate30.errors : vErrors.concat(validate30.errors);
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
  validate51.errors = vErrors;
  return errors === 0;
}
validate51.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
const pattern104 = new RegExp("^([0-9a-f]{40}|[0-9a-f]{64})$", "u");
function validate44(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:session:TurnExecutionResult:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate44.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (data && typeof data == "object" && !Array.isArray(data)) {
    const tag0 = data.variant;
    if (typeof tag0 == "string") {
      if (tag0 === "completed") {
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
          if (data.logicalTurn === undefined) {
            const err1 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "logicalTurn" },
              message: "must have required property '" + "logicalTurn" + "'",
            };
            if (vErrors === null) {
              vErrors = [err1];
            } else {
              vErrors.push(err1);
            }
            errors++;
          }
          if (data.fence === undefined) {
            const err2 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "fence" },
              message: "must have required property '" + "fence" + "'",
            };
            if (vErrors === null) {
              vErrors = [err2];
            } else {
              vErrors.push(err2);
            }
            errors++;
          }
          if (data.journalRef === undefined) {
            const err3 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "journalRef" },
              message: "must have required property '" + "journalRef" + "'",
            };
            if (vErrors === null) {
              vErrors = [err3];
            } else {
              vErrors.push(err3);
            }
            errors++;
          }
          if (data.journalDigest === undefined) {
            const err4 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "journalDigest" },
              message: "must have required property '" + "journalDigest" + "'",
            };
            if (vErrors === null) {
              vErrors = [err4];
            } else {
              vErrors.push(err4);
            }
            errors++;
          }
          if (data.consumedDeliveryIds === undefined) {
            const err5 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "consumedDeliveryIds" },
              message: "must have required property '" + "consumedDeliveryIds" + "'",
            };
            if (vErrors === null) {
              vErrors = [err5];
            } else {
              vErrors.push(err5);
            }
            errors++;
          }
          if (data.stagedRequests === undefined) {
            const err6 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "stagedRequests" },
              message: "must have required property '" + "stagedRequests" + "'",
            };
            if (vErrors === null) {
              vErrors = [err6];
            } else {
              vErrors.push(err6);
            }
            errors++;
          }
          if (data.failureObservations === undefined) {
            const err7 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "failureObservations" },
              message: "must have required property '" + "failureObservations" + "'",
            };
            if (vErrors === null) {
              vErrors = [err7];
            } else {
              vErrors.push(err7);
            }
            errors++;
          }
          if (data.stopReason === undefined) {
            const err8 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "stopReason" },
              message: "must have required property '" + "stopReason" + "'",
            };
            if (vErrors === null) {
              vErrors = [err8];
            } else {
              vErrors.push(err8);
            }
            errors++;
          }
          if (data.turnOutcome === undefined) {
            const err9 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "turnOutcome" },
              message: "must have required property '" + "turnOutcome" + "'",
            };
            if (vErrors === null) {
              vErrors = [err9];
            } else {
              vErrors.push(err9);
            }
            errors++;
          }
          if (data.usageRef === undefined) {
            const err10 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "usageRef" },
              message: "must have required property '" + "usageRef" + "'",
            };
            if (vErrors === null) {
              vErrors = [err10];
            } else {
              vErrors.push(err10);
            }
            errors++;
          }
          for (const key0 in data) {
            if (!func1.call(schema133.oneOf[0].properties, key0)) {
              const err11 = {
                instancePath,
                schemaPath: "#/oneOf/0/additionalProperties",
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
          if (data.variant !== undefined) {
            if ("completed" !== data.variant) {
              const err12 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/0/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "completed" },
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
          if (data.logicalTurn !== undefined) {
            if (
              !validate30(data.logicalTurn, {
                instancePath: instancePath + "/logicalTurn",
                parentData: data,
                parentDataProperty: "logicalTurn",
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate30.errors : vErrors.concat(validate30.errors);
              errors = vErrors.length;
            }
          }
          if (data.fence !== undefined) {
            if (
              !validate23(data.fence, {
                instancePath: instancePath + "/fence",
                parentData: data,
                parentDataProperty: "fence",
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate23.errors : vErrors.concat(validate23.errors);
              errors = vErrors.length;
            }
          }
          if (data.journalRef !== undefined) {
            let data3 = data.journalRef;
            if (typeof data3 === "string") {
              if (!pattern4.test(data3)) {
                const err13 = {
                  instancePath: instancePath + "/journalRef",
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
                instancePath: instancePath + "/journalRef",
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
          if (data.journalDigest !== undefined) {
            let data4 = data.journalDigest;
            if (typeof data4 === "string") {
              if (!pattern10.test(data4)) {
                const err15 = {
                  instancePath: instancePath + "/journalDigest",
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
                instancePath: instancePath + "/journalDigest",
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
          if (data.quotaObservation !== undefined) {
            if (
              !validate47(data.quotaObservation, {
                instancePath: instancePath + "/quotaObservation",
                parentData: data,
                parentDataProperty: "quotaObservation",
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate47.errors : vErrors.concat(validate47.errors);
              errors = vErrors.length;
            }
          }
          if (data.wipCommit !== undefined) {
            let data6 = data.wipCommit;
            if (typeof data6 === "string") {
              if (!pattern104.test(data6)) {
                const err17 = {
                  instancePath: instancePath + "/wipCommit",
                  schemaPath: "#/oneOf/0/properties/wipCommit/pattern",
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
                instancePath: instancePath + "/wipCommit",
                schemaPath: "#/oneOf/0/properties/wipCommit/type",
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
          if (data.consumedDeliveryIds !== undefined) {
            let data7 = data.consumedDeliveryIds;
            if (Array.isArray(data7)) {
              const len0 = data7.length;
              for (let i0 = 0; i0 < len0; i0++) {
                let data8 = data7[i0];
                if (typeof data8 === "string") {
                  if (!pattern4.test(data8)) {
                    const err19 = {
                      instancePath: instancePath + "/consumedDeliveryIds/" + i0,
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
                    instancePath: instancePath + "/consumedDeliveryIds/" + i0,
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
              let i1 = data7.length;
              let j0;
              if (i1 > 1) {
                outer0: for (; i1--; ) {
                  for (j0 = i1; j0--; ) {
                    if (func0(data7[i1], data7[j0])) {
                      const err21 = {
                        instancePath: instancePath + "/consumedDeliveryIds",
                        schemaPath: "#/oneOf/0/properties/consumedDeliveryIds/uniqueItems",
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
                instancePath: instancePath + "/consumedDeliveryIds",
                schemaPath: "#/oneOf/0/properties/consumedDeliveryIds/type",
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
          if (data.stagedRequests !== undefined) {
            let data9 = data.stagedRequests;
            if (Array.isArray(data9)) {
              const len1 = data9.length;
              for (let i2 = 0; i2 < len1; i2++) {
                if (
                  !validate51(data9[i2], {
                    instancePath: instancePath + "/stagedRequests/" + i2,
                    parentData: data9,
                    parentDataProperty: i2,
                    rootData,
                    dynamicAnchors,
                  })
                ) {
                  vErrors = vErrors === null ? validate51.errors : vErrors.concat(validate51.errors);
                  errors = vErrors.length;
                }
              }
              let i3 = data9.length;
              let j1;
              if (i3 > 1) {
                outer1: for (; i3--; ) {
                  for (j1 = i3; j1--; ) {
                    if (func0(data9[i3], data9[j1])) {
                      const err23 = {
                        instancePath: instancePath + "/stagedRequests",
                        schemaPath: "#/oneOf/0/properties/stagedRequests/uniqueItems",
                        keyword: "uniqueItems",
                        params: { i: i3, j: j1 },
                        message: "must NOT have duplicate items (items ## " + j1 + " and " + i3 + " are identical)",
                      };
                      if (vErrors === null) {
                        vErrors = [err23];
                      } else {
                        vErrors.push(err23);
                      }
                      errors++;
                      break outer1;
                    }
                  }
                }
              }
            } else {
              const err24 = {
                instancePath: instancePath + "/stagedRequests",
                schemaPath: "#/oneOf/0/properties/stagedRequests/type",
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
          if (data.failureObservations !== undefined) {
            if (
              !validate34(data.failureObservations, {
                instancePath: instancePath + "/failureObservations",
                parentData: data,
                parentDataProperty: "failureObservations",
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate34.errors : vErrors.concat(validate34.errors);
              errors = vErrors.length;
            }
          }
          if (data.stopReason !== undefined) {
            let data12 = data.stopReason;
            if (typeof data12 !== "string") {
              const err25 = {
                instancePath: instancePath + "/stopReason",
                schemaPath: "#/oneOf/0/properties/stopReason/type",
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
            if (!(data12 === "end" || data12 === "waiting" || data12 === "max_steps")) {
              const err26 = {
                instancePath: instancePath + "/stopReason",
                schemaPath: "#/oneOf/0/properties/stopReason/enum",
                keyword: "enum",
                params: { allowedValues: schema133.oneOf[0].properties.stopReason.enum },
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
          if (data.turnOutcome !== undefined) {
            let data13 = data.turnOutcome;
            if (typeof data13 !== "string") {
              const err27 = {
                instancePath: instancePath + "/turnOutcome",
                schemaPath: "#/oneOf/0/properties/turnOutcome/type",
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
            if (
              !(
                data13 === "continue" ||
                data13 === "waiting_for" ||
                data13 === "approval_requested" ||
                data13 === "result"
              )
            ) {
              const err28 = {
                instancePath: instancePath + "/turnOutcome",
                schemaPath: "#/oneOf/0/properties/turnOutcome/enum",
                keyword: "enum",
                params: { allowedValues: schema133.oneOf[0].properties.turnOutcome.enum },
                message: "must be equal to one of the allowed values",
              };
              if (vErrors === null) {
                vErrors = [err28];
              } else {
                vErrors.push(err28);
              }
              errors++;
            }
          }
          if (data.usageRef !== undefined) {
            let data14 = data.usageRef;
            if (typeof data14 === "string") {
              if (!pattern4.test(data14)) {
                const err29 = {
                  instancePath: instancePath + "/usageRef",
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
                instancePath: instancePath + "/usageRef",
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
            instancePath,
            schemaPath: "#/oneOf/0/type",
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
        var props1 = true;
      } else if (tag0 === "limit_hit") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.variant === undefined) {
            const err32 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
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
          if (data.logicalTurn === undefined) {
            const err33 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "logicalTurn" },
              message: "must have required property '" + "logicalTurn" + "'",
            };
            if (vErrors === null) {
              vErrors = [err33];
            } else {
              vErrors.push(err33);
            }
            errors++;
          }
          if (data.fence === undefined) {
            const err34 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "fence" },
              message: "must have required property '" + "fence" + "'",
            };
            if (vErrors === null) {
              vErrors = [err34];
            } else {
              vErrors.push(err34);
            }
            errors++;
          }
          if (data.kind === undefined) {
            const err35 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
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
          for (const key1 in data) {
            if (
              !(
                key1 === "variant" ||
                key1 === "logicalTurn" ||
                key1 === "fence" ||
                key1 === "kind" ||
                key1 === "resetsAt" ||
                key1 === "quotaObservation" ||
                key1 === "wipCommit"
              )
            ) {
              const err36 = {
                instancePath,
                schemaPath: "#/oneOf/1/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key1 },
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
          if (data.variant !== undefined) {
            if ("limit_hit" !== data.variant) {
              const err37 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/1/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "limit_hit" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err37];
              } else {
                vErrors.push(err37);
              }
              errors++;
            }
          }
          if (data.logicalTurn !== undefined) {
            if (
              !validate30(data.logicalTurn, {
                instancePath: instancePath + "/logicalTurn",
                parentData: data,
                parentDataProperty: "logicalTurn",
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate30.errors : vErrors.concat(validate30.errors);
              errors = vErrors.length;
            }
          }
          if (data.fence !== undefined) {
            if (
              !validate23(data.fence, {
                instancePath: instancePath + "/fence",
                parentData: data,
                parentDataProperty: "fence",
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate23.errors : vErrors.concat(validate23.errors);
              errors = vErrors.length;
            }
          }
          if (data.kind !== undefined) {
            let data18 = data.kind;
            if (typeof data18 !== "string") {
              const err38 = {
                instancePath: instancePath + "/kind",
                schemaPath: "#/oneOf/1/properties/kind/type",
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
            if (!(data18 === "rate" || data18 === "quota")) {
              const err39 = {
                instancePath: instancePath + "/kind",
                schemaPath: "#/oneOf/1/properties/kind/enum",
                keyword: "enum",
                params: { allowedValues: schema133.oneOf[1].properties.kind.enum },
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
          if (data.resetsAt !== undefined) {
            let data19 = data.resetsAt;
            if (typeof data19 === "string") {
              if (!pattern51.test(data19)) {
                const err40 = {
                  instancePath: instancePath + "/resetsAt",
                  schemaPath: "urn:factory:common:Instant:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" },
                  message: 'must match pattern "' + "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err40];
                } else {
                  vErrors.push(err40);
                }
                errors++;
              }
              if (!formats0(data19)) {
                const err41 = {
                  instancePath: instancePath + "/resetsAt",
                  schemaPath: "urn:factory:common:Instant:1/format",
                  keyword: "format",
                  params: { format: "date-time" },
                  message: 'must match format "' + "date-time" + '"',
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
                instancePath: instancePath + "/resetsAt",
                schemaPath: "urn:factory:common:Instant:1/type",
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
          if (data.quotaObservation !== undefined) {
            if (
              !validate47(data.quotaObservation, {
                instancePath: instancePath + "/quotaObservation",
                parentData: data,
                parentDataProperty: "quotaObservation",
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate47.errors : vErrors.concat(validate47.errors);
              errors = vErrors.length;
            }
          }
          if (data.wipCommit !== undefined) {
            let data21 = data.wipCommit;
            if (typeof data21 === "string") {
              if (!pattern104.test(data21)) {
                const err43 = {
                  instancePath: instancePath + "/wipCommit",
                  schemaPath: "#/oneOf/1/properties/wipCommit/pattern",
                  keyword: "pattern",
                  params: { pattern: "^([0-9a-f]{40}|[0-9a-f]{64})$" },
                  message: 'must match pattern "' + "^([0-9a-f]{40}|[0-9a-f]{64})$" + '"',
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
                instancePath: instancePath + "/wipCommit",
                schemaPath: "#/oneOf/1/properties/wipCommit/type",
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
        } else {
          const err45 = {
            instancePath,
            schemaPath: "#/oneOf/1/type",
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
        if (props1 !== true) {
          props1 = true;
        }
      } else {
        const err46 = {
          instancePath,
          schemaPath: "#/discriminator",
          keyword: "discriminator",
          params: { error: "mapping", tag: "variant", tagValue: tag0 },
          message: 'value of tag "variant" must be in oneOf',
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
        instancePath,
        schemaPath: "#/discriminator",
        keyword: "discriminator",
        params: { error: "tag", tag: "variant", tagValue: tag0 },
        message: 'tag "variant" must be string',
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
      schemaPath: "#/type",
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
  validate44.errors = vErrors;
  evaluated0.props = props1;
  return errors === 0;
}
validate44.evaluated = { dynamicProps: true, dynamicItems: false };
function validate39(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:session:JournalRef:1" */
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
      if (tag0 === "found") {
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
          if (data.projectId === undefined) {
            const err1 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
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
          if (data.runId === undefined) {
            const err2 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "runId" },
              message: "must have required property '" + "runId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err2];
            } else {
              vErrors.push(err2);
            }
            errors++;
          }
          if (data.logicalTurn === undefined) {
            const err3 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "logicalTurn" },
              message: "must have required property '" + "logicalTurn" + "'",
            };
            if (vErrors === null) {
              vErrors = [err3];
            } else {
              vErrors.push(err3);
            }
            errors++;
          }
          if (data.fence === undefined) {
            const err4 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "fence" },
              message: "must have required property '" + "fence" + "'",
            };
            if (vErrors === null) {
              vErrors = [err4];
            } else {
              vErrors.push(err4);
            }
            errors++;
          }
          if (data.batchId === undefined) {
            const err5 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "batchId" },
              message: "must have required property '" + "batchId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err5];
            } else {
              vErrors.push(err5);
            }
            errors++;
          }
          if (data.phase === undefined) {
            const err6 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "phase" },
              message: "must have required property '" + "phase" + "'",
            };
            if (vErrors === null) {
              vErrors = [err6];
            } else {
              vErrors.push(err6);
            }
            errors++;
          }
          if (data.journalId === undefined) {
            const err7 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "journalId" },
              message: "must have required property '" + "journalId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err7];
            } else {
              vErrors.push(err7);
            }
            errors++;
          }
          if (data.digest === undefined) {
            const err8 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "digest" },
              message: "must have required property '" + "digest" + "'",
            };
            if (vErrors === null) {
              vErrors = [err8];
            } else {
              vErrors.push(err8);
            }
            errors++;
          }
          for (const key0 in data) {
            if (!func1.call(schema126.oneOf[0].properties, key0)) {
              const err9 = {
                instancePath,
                schemaPath: "#/oneOf/0/additionalProperties",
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
          if (data.variant !== undefined) {
            if ("found" !== data.variant) {
              const err10 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/0/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "found" },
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
          if (data.projectId !== undefined) {
            let data1 = data.projectId;
            if (typeof data1 === "string") {
              if (!pattern4.test(data1)) {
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
          if (data.runId !== undefined) {
            let data2 = data.runId;
            if (typeof data2 === "string") {
              if (!pattern4.test(data2)) {
                const err13 = {
                  instancePath: instancePath + "/runId",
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
                instancePath: instancePath + "/runId",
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
          if (data.logicalTurn !== undefined) {
            if (
              !validate30(data.logicalTurn, {
                instancePath: instancePath + "/logicalTurn",
                parentData: data,
                parentDataProperty: "logicalTurn",
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate30.errors : vErrors.concat(validate30.errors);
              errors = vErrors.length;
            }
          }
          if (data.fence !== undefined) {
            if (
              !validate23(data.fence, {
                instancePath: instancePath + "/fence",
                parentData: data,
                parentDataProperty: "fence",
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate23.errors : vErrors.concat(validate23.errors);
              errors = vErrors.length;
            }
          }
          if (data.batchId !== undefined) {
            let data5 = data.batchId;
            if (typeof data5 === "string") {
              if (!pattern4.test(data5)) {
                const err15 = {
                  instancePath: instancePath + "/batchId",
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
                instancePath: instancePath + "/batchId",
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
          if (data.phase !== undefined) {
            let data6 = data.phase;
            if (typeof data6 !== "string") {
              const err17 = {
                instancePath: instancePath + "/phase",
                schemaPath: "#/oneOf/0/properties/phase/type",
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
            if (!(data6 === "started" || data6 === "completed" || data6 === "limit_hit" || data6 === "lost")) {
              const err18 = {
                instancePath: instancePath + "/phase",
                schemaPath: "#/oneOf/0/properties/phase/enum",
                keyword: "enum",
                params: { allowedValues: schema126.oneOf[0].properties.phase.enum },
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
          if (data.resumeRef !== undefined) {
            let data7 = data.resumeRef;
            if (typeof data7 === "string") {
              if (!pattern4.test(data7)) {
                const err19 = {
                  instancePath: instancePath + "/resumeRef",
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
                instancePath: instancePath + "/resumeRef",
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
          if (data.loss !== undefined) {
            if (
              !validate42(data.loss, {
                instancePath: instancePath + "/loss",
                parentData: data,
                parentDataProperty: "loss",
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate42.errors : vErrors.concat(validate42.errors);
              errors = vErrors.length;
            }
          }
          if (data.result !== undefined) {
            if (
              !validate44(data.result, {
                instancePath: instancePath + "/result",
                parentData: data,
                parentDataProperty: "result",
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate44.errors : vErrors.concat(validate44.errors);
              errors = vErrors.length;
            }
          }
          if (data.journalId !== undefined) {
            let data10 = data.journalId;
            if (typeof data10 === "string") {
              if (!pattern4.test(data10)) {
                const err21 = {
                  instancePath: instancePath + "/journalId",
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
                instancePath: instancePath + "/journalId",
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
          if (data.digest !== undefined) {
            let data11 = data.digest;
            if (typeof data11 === "string") {
              if (!pattern10.test(data11)) {
                const err23 = {
                  instancePath: instancePath + "/digest",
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
                instancePath: instancePath + "/digest",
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
        } else {
          const err25 = {
            instancePath,
            schemaPath: "#/oneOf/0/type",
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
        var props1 = true;
      } else if (tag0 === "missing") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.variant === undefined) {
            const err26 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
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
          if (data.projectId === undefined) {
            const err27 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "projectId" },
              message: "must have required property '" + "projectId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err27];
            } else {
              vErrors.push(err27);
            }
            errors++;
          }
          if (data.runId === undefined) {
            const err28 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "runId" },
              message: "must have required property '" + "runId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err28];
            } else {
              vErrors.push(err28);
            }
            errors++;
          }
          if (data.logicalTurn === undefined) {
            const err29 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "logicalTurn" },
              message: "must have required property '" + "logicalTurn" + "'",
            };
            if (vErrors === null) {
              vErrors = [err29];
            } else {
              vErrors.push(err29);
            }
            errors++;
          }
          for (const key1 in data) {
            if (!(key1 === "variant" || key1 === "projectId" || key1 === "runId" || key1 === "logicalTurn")) {
              const err30 = {
                instancePath,
                schemaPath: "#/oneOf/1/additionalProperties",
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
          if (data.variant !== undefined) {
            if ("missing" !== data.variant) {
              const err31 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/1/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "missing" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err31];
              } else {
                vErrors.push(err31);
              }
              errors++;
            }
          }
          if (data.projectId !== undefined) {
            let data13 = data.projectId;
            if (typeof data13 === "string") {
              if (!pattern4.test(data13)) {
                const err32 = {
                  instancePath: instancePath + "/projectId",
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
                instancePath: instancePath + "/projectId",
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
          if (data.runId !== undefined) {
            let data14 = data.runId;
            if (typeof data14 === "string") {
              if (!pattern4.test(data14)) {
                const err34 = {
                  instancePath: instancePath + "/runId",
                  schemaPath: "urn:factory:common:RunId:1/pattern",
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
                instancePath: instancePath + "/runId",
                schemaPath: "urn:factory:common:RunId:1/type",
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
          if (data.logicalTurn !== undefined) {
            if (
              !validate30(data.logicalTurn, {
                instancePath: instancePath + "/logicalTurn",
                parentData: data,
                parentDataProperty: "logicalTurn",
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate30.errors : vErrors.concat(validate30.errors);
              errors = vErrors.length;
            }
          }
        } else {
          const err36 = {
            instancePath,
            schemaPath: "#/oneOf/1/type",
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
        if (props1 !== true) {
          props1 = true;
        }
      } else {
        const err37 = {
          instancePath,
          schemaPath: "#/discriminator",
          keyword: "discriminator",
          params: { error: "mapping", tag: "variant", tagValue: tag0 },
          message: 'value of tag "variant" must be in oneOf',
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
        instancePath,
        schemaPath: "#/discriminator",
        keyword: "discriminator",
        params: { error: "tag", tag: "variant", tagValue: tag0 },
        message: 'tag "variant" must be string',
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
  validate39.errors = vErrors;
  evaluated0.props = props1;
  return errors === 0;
}
validate39.evaluated = { dynamicProps: true, dynamicItems: false };
export const validateJournalRequest = validate60;
const schema153 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:session:JournalRequest:1",
  title: "JournalRequest",
  $comment: "lifecycle: draft.",
  description:
    "Read only the named attempt of this turn under the current fence. Verify prior provenance in the authenticated host binding. Missing means absent. Reject corrupt or inaccessible journals.",
  type: "object",
  additionalProperties: false,
  required: ["projectId", "runId", "logicalTurn", "originalAttemptId", "fence"],
  properties: {
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    runId: { $ref: "urn:factory:common:RunId:1" },
    logicalTurn: { $ref: "urn:factory:common:LogicalTurn:1" },
    originalAttemptId: { $ref: "urn:factory:common:AttemptId:1" },
    fence: { $ref: "urn:factory:common:Fence:1" },
  },
};
function validate60(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:session:JournalRequest:1" */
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
    if (data.logicalTurn === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "logicalTurn" },
        message: "must have required property '" + "logicalTurn" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.originalAttemptId === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "originalAttemptId" },
        message: "must have required property '" + "originalAttemptId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.fence === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "fence" },
        message: "must have required property '" + "fence" + "'",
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
          key0 === "runId" ||
          key0 === "logicalTurn" ||
          key0 === "originalAttemptId" ||
          key0 === "fence"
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
        if (!pattern4.test(data0)) {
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
    if (data.runId !== undefined) {
      let data1 = data.runId;
      if (typeof data1 === "string") {
        if (!pattern4.test(data1)) {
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
    if (data.logicalTurn !== undefined) {
      if (
        !validate30(data.logicalTurn, {
          instancePath: instancePath + "/logicalTurn",
          parentData: data,
          parentDataProperty: "logicalTurn",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate30.errors : vErrors.concat(validate30.errors);
        errors = vErrors.length;
      }
    }
    if (data.originalAttemptId !== undefined) {
      let data3 = data.originalAttemptId;
      if (typeof data3 === "string") {
        if (!pattern4.test(data3)) {
          const err10 = {
            instancePath: instancePath + "/originalAttemptId",
            schemaPath: "urn:factory:common:AttemptId:1/pattern",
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
          instancePath: instancePath + "/originalAttemptId",
          schemaPath: "urn:factory:common:AttemptId:1/type",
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
    if (data.fence !== undefined) {
      if (
        !validate23(data.fence, {
          instancePath: instancePath + "/fence",
          parentData: data,
          parentDataProperty: "fence",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate23.errors : vErrors.concat(validate23.errors);
        errors = vErrors.length;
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
  validate60.errors = vErrors;
  return errors === 0;
}
validate60.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateLaunchContent = validate63;
const schema157 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:session:LaunchContent:1",
  title: "LaunchContent",
  $comment: "lifecycle: draft.",
  description:
    "Host input pinned by AssemblyReceipt.launchContentDigest. Omit workspace for a run without a clone. With workspace.start the clone begins at an earlier attempt's commit, read from the host's sealed mirror of that turn. The change is still counted from baseRevision, and a run that adds no commit to that start made none. Resolve each skill by ID and verify its bytes before mounting it read-only. With review, the run only reads: workspace is then required, and its baseRevision is the commit under review.",
  type: "object",
  additionalProperties: false,
  required: ["model", "effort", "sandboxImageDigest", "skills", "rules"],
  properties: {
    writer: { type: "boolean", description: "This role writes the task branch." },
    workspace: {
      type: "object",
      additionalProperties: false,
      required: ["repository", "baseRevision"],
      properties: {
        repository: { $ref: "urn:factory:common:Id:1" },
        baseRevision: { type: "string", pattern: "^([0-9a-f]{40}|[0-9a-f]{64})$" },
        start: {
          type: "object",
          additionalProperties: false,
          required: ["headRevision", "journalId"],
          properties: {
            headRevision: { type: "string", pattern: "^([0-9a-f]{40}|[0-9a-f]{64})$" },
            journalId: { type: "string", pattern: "^journal-[0-9a-f]{64}$" },
          },
        },
        continueFrom: {
          description: "A sealed change of this run. Keep start as the earlier pass for comparison.",
          type: "object",
          additionalProperties: false,
          required: ["headRevision", "journalId"],
          properties: {
            headRevision: { type: "string", pattern: "^([0-9a-f]{40}|[0-9a-f]{64})$" },
            journalId: { type: "string", pattern: "^journal-[0-9a-f]{64}$" },
          },
        },
      },
    },
    research: {
      description: "Read only the intake revision, with no network or factory tools. The host supplies the identity.",
      type: "object",
      additionalProperties: false,
      required: ["kind", "itemId", "traversalId"],
      properties: {
        kind: { type: "string", enum: ["brief", "report", "triage", "test"] },
        itemId: { $ref: "urn:factory:common:ItemId:1" },
        traversalId: { $ref: "urn:factory:common:Id:1" },
      },
    },
    review: {
      description:
        "The finished change that this run reviews. journalId names the host's sealed copy of it, which is cloned instead of the repository. diffDigest is the one of the change's stored summary.",
      type: "object",
      additionalProperties: false,
      required: ["baseRevision", "diffDigest", "journalId"],
      properties: {
        baseRevision: { type: "string", pattern: "^([0-9a-f]{40}|[0-9a-f]{64})$" },
        diffDigest: { $ref: "urn:factory:common:Digest:1", "x-factory-digest": "bytes" },
        journalId: { type: "string", pattern: "^journal-[0-9a-f]{64}$" },
      },
    },
    model: { type: "string", minLength: 1 },
    effort: { $ref: "urn:factory:common:Id:1" },
    sandboxImageDigest: { $ref: "urn:factory:common:Digest:1", "x-factory-digest": "bytes" },
    skills: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["skillId", "digest"],
        properties: {
          skillId: { $ref: "urn:factory:common:Id:1" },
          digest: { $ref: "urn:factory:common:Digest:1", "x-factory-digest": "bytes" },
        },
      },
    },
    rules: { type: "string" },
  },
};
const func15 = req2.default;
const pattern119 = new RegExp("^journal-[0-9a-f]{64}$", "u");
function validate63(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:session:LaunchContent:1" */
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
    if (data.model === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "model" },
        message: "must have required property '" + "model" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.effort === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "effort" },
        message: "must have required property '" + "effort" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.sandboxImageDigest === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "sandboxImageDigest" },
        message: "must have required property '" + "sandboxImageDigest" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.skills === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "skills" },
        message: "must have required property '" + "skills" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.rules === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "rules" },
        message: "must have required property '" + "rules" + "'",
      };
      if (vErrors === null) {
        vErrors = [err4];
      } else {
        vErrors.push(err4);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!func1.call(schema157.properties, key0)) {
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
    if (data.writer !== undefined) {
      if (typeof data.writer !== "boolean") {
        const err6 = {
          instancePath: instancePath + "/writer",
          schemaPath: "#/properties/writer/type",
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
    if (data.workspace !== undefined) {
      let data1 = data.workspace;
      if (data1 && typeof data1 == "object" && !Array.isArray(data1)) {
        if (data1.repository === undefined) {
          const err7 = {
            instancePath: instancePath + "/workspace",
            schemaPath: "#/properties/workspace/required",
            keyword: "required",
            params: { missingProperty: "repository" },
            message: "must have required property '" + "repository" + "'",
          };
          if (vErrors === null) {
            vErrors = [err7];
          } else {
            vErrors.push(err7);
          }
          errors++;
        }
        if (data1.baseRevision === undefined) {
          const err8 = {
            instancePath: instancePath + "/workspace",
            schemaPath: "#/properties/workspace/required",
            keyword: "required",
            params: { missingProperty: "baseRevision" },
            message: "must have required property '" + "baseRevision" + "'",
          };
          if (vErrors === null) {
            vErrors = [err8];
          } else {
            vErrors.push(err8);
          }
          errors++;
        }
        for (const key1 in data1) {
          if (!(key1 === "repository" || key1 === "baseRevision" || key1 === "start" || key1 === "continueFrom")) {
            const err9 = {
              instancePath: instancePath + "/workspace",
              schemaPath: "#/properties/workspace/additionalProperties",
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
        if (data1.repository !== undefined) {
          let data2 = data1.repository;
          if (typeof data2 === "string") {
            if (!pattern4.test(data2)) {
              const err10 = {
                instancePath: instancePath + "/workspace/repository",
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
              instancePath: instancePath + "/workspace/repository",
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
        if (data1.baseRevision !== undefined) {
          let data3 = data1.baseRevision;
          if (typeof data3 === "string") {
            if (!pattern104.test(data3)) {
              const err12 = {
                instancePath: instancePath + "/workspace/baseRevision",
                schemaPath: "#/properties/workspace/properties/baseRevision/pattern",
                keyword: "pattern",
                params: { pattern: "^([0-9a-f]{40}|[0-9a-f]{64})$" },
                message: 'must match pattern "' + "^([0-9a-f]{40}|[0-9a-f]{64})$" + '"',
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
              instancePath: instancePath + "/workspace/baseRevision",
              schemaPath: "#/properties/workspace/properties/baseRevision/type",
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
        if (data1.start !== undefined) {
          let data4 = data1.start;
          if (data4 && typeof data4 == "object" && !Array.isArray(data4)) {
            if (data4.headRevision === undefined) {
              const err14 = {
                instancePath: instancePath + "/workspace/start",
                schemaPath: "#/properties/workspace/properties/start/required",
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
            if (data4.journalId === undefined) {
              const err15 = {
                instancePath: instancePath + "/workspace/start",
                schemaPath: "#/properties/workspace/properties/start/required",
                keyword: "required",
                params: { missingProperty: "journalId" },
                message: "must have required property '" + "journalId" + "'",
              };
              if (vErrors === null) {
                vErrors = [err15];
              } else {
                vErrors.push(err15);
              }
              errors++;
            }
            for (const key2 in data4) {
              if (!(key2 === "headRevision" || key2 === "journalId")) {
                const err16 = {
                  instancePath: instancePath + "/workspace/start",
                  schemaPath: "#/properties/workspace/properties/start/additionalProperties",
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
            if (data4.headRevision !== undefined) {
              let data5 = data4.headRevision;
              if (typeof data5 === "string") {
                if (!pattern104.test(data5)) {
                  const err17 = {
                    instancePath: instancePath + "/workspace/start/headRevision",
                    schemaPath: "#/properties/workspace/properties/start/properties/headRevision/pattern",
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
                  instancePath: instancePath + "/workspace/start/headRevision",
                  schemaPath: "#/properties/workspace/properties/start/properties/headRevision/type",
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
            if (data4.journalId !== undefined) {
              let data6 = data4.journalId;
              if (typeof data6 === "string") {
                if (!pattern119.test(data6)) {
                  const err19 = {
                    instancePath: instancePath + "/workspace/start/journalId",
                    schemaPath: "#/properties/workspace/properties/start/properties/journalId/pattern",
                    keyword: "pattern",
                    params: { pattern: "^journal-[0-9a-f]{64}$" },
                    message: 'must match pattern "' + "^journal-[0-9a-f]{64}$" + '"',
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
                  instancePath: instancePath + "/workspace/start/journalId",
                  schemaPath: "#/properties/workspace/properties/start/properties/journalId/type",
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
              instancePath: instancePath + "/workspace/start",
              schemaPath: "#/properties/workspace/properties/start/type",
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
        if (data1.continueFrom !== undefined) {
          let data7 = data1.continueFrom;
          if (data7 && typeof data7 == "object" && !Array.isArray(data7)) {
            if (data7.headRevision === undefined) {
              const err22 = {
                instancePath: instancePath + "/workspace/continueFrom",
                schemaPath: "#/properties/workspace/properties/continueFrom/required",
                keyword: "required",
                params: { missingProperty: "headRevision" },
                message: "must have required property '" + "headRevision" + "'",
              };
              if (vErrors === null) {
                vErrors = [err22];
              } else {
                vErrors.push(err22);
              }
              errors++;
            }
            if (data7.journalId === undefined) {
              const err23 = {
                instancePath: instancePath + "/workspace/continueFrom",
                schemaPath: "#/properties/workspace/properties/continueFrom/required",
                keyword: "required",
                params: { missingProperty: "journalId" },
                message: "must have required property '" + "journalId" + "'",
              };
              if (vErrors === null) {
                vErrors = [err23];
              } else {
                vErrors.push(err23);
              }
              errors++;
            }
            for (const key3 in data7) {
              if (!(key3 === "headRevision" || key3 === "journalId")) {
                const err24 = {
                  instancePath: instancePath + "/workspace/continueFrom",
                  schemaPath: "#/properties/workspace/properties/continueFrom/additionalProperties",
                  keyword: "additionalProperties",
                  params: { additionalProperty: key3 },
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
            if (data7.headRevision !== undefined) {
              let data8 = data7.headRevision;
              if (typeof data8 === "string") {
                if (!pattern104.test(data8)) {
                  const err25 = {
                    instancePath: instancePath + "/workspace/continueFrom/headRevision",
                    schemaPath: "#/properties/workspace/properties/continueFrom/properties/headRevision/pattern",
                    keyword: "pattern",
                    params: { pattern: "^([0-9a-f]{40}|[0-9a-f]{64})$" },
                    message: 'must match pattern "' + "^([0-9a-f]{40}|[0-9a-f]{64})$" + '"',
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
                  instancePath: instancePath + "/workspace/continueFrom/headRevision",
                  schemaPath: "#/properties/workspace/properties/continueFrom/properties/headRevision/type",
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
            if (data7.journalId !== undefined) {
              let data9 = data7.journalId;
              if (typeof data9 === "string") {
                if (!pattern119.test(data9)) {
                  const err27 = {
                    instancePath: instancePath + "/workspace/continueFrom/journalId",
                    schemaPath: "#/properties/workspace/properties/continueFrom/properties/journalId/pattern",
                    keyword: "pattern",
                    params: { pattern: "^journal-[0-9a-f]{64}$" },
                    message: 'must match pattern "' + "^journal-[0-9a-f]{64}$" + '"',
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
                  instancePath: instancePath + "/workspace/continueFrom/journalId",
                  schemaPath: "#/properties/workspace/properties/continueFrom/properties/journalId/type",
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
              instancePath: instancePath + "/workspace/continueFrom",
              schemaPath: "#/properties/workspace/properties/continueFrom/type",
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
          instancePath: instancePath + "/workspace",
          schemaPath: "#/properties/workspace/type",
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
    if (data.research !== undefined) {
      let data10 = data.research;
      if (data10 && typeof data10 == "object" && !Array.isArray(data10)) {
        if (data10.kind === undefined) {
          const err31 = {
            instancePath: instancePath + "/research",
            schemaPath: "#/properties/research/required",
            keyword: "required",
            params: { missingProperty: "kind" },
            message: "must have required property '" + "kind" + "'",
          };
          if (vErrors === null) {
            vErrors = [err31];
          } else {
            vErrors.push(err31);
          }
          errors++;
        }
        if (data10.itemId === undefined) {
          const err32 = {
            instancePath: instancePath + "/research",
            schemaPath: "#/properties/research/required",
            keyword: "required",
            params: { missingProperty: "itemId" },
            message: "must have required property '" + "itemId" + "'",
          };
          if (vErrors === null) {
            vErrors = [err32];
          } else {
            vErrors.push(err32);
          }
          errors++;
        }
        if (data10.traversalId === undefined) {
          const err33 = {
            instancePath: instancePath + "/research",
            schemaPath: "#/properties/research/required",
            keyword: "required",
            params: { missingProperty: "traversalId" },
            message: "must have required property '" + "traversalId" + "'",
          };
          if (vErrors === null) {
            vErrors = [err33];
          } else {
            vErrors.push(err33);
          }
          errors++;
        }
        for (const key4 in data10) {
          if (!(key4 === "kind" || key4 === "itemId" || key4 === "traversalId")) {
            const err34 = {
              instancePath: instancePath + "/research",
              schemaPath: "#/properties/research/additionalProperties",
              keyword: "additionalProperties",
              params: { additionalProperty: key4 },
              message: "must NOT have additional properties",
            };
            if (vErrors === null) {
              vErrors = [err34];
            } else {
              vErrors.push(err34);
            }
            errors++;
          }
        }
        if (data10.kind !== undefined) {
          let data11 = data10.kind;
          if (typeof data11 !== "string") {
            const err35 = {
              instancePath: instancePath + "/research/kind",
              schemaPath: "#/properties/research/properties/kind/type",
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
          if (!(data11 === "brief" || data11 === "report" || data11 === "triage" || data11 === "test")) {
            const err36 = {
              instancePath: instancePath + "/research/kind",
              schemaPath: "#/properties/research/properties/kind/enum",
              keyword: "enum",
              params: { allowedValues: schema157.properties.research.properties.kind.enum },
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
        if (data10.itemId !== undefined) {
          let data12 = data10.itemId;
          if (typeof data12 === "string") {
            if (!pattern4.test(data12)) {
              const err37 = {
                instancePath: instancePath + "/research/itemId",
                schemaPath: "urn:factory:common:ItemId:1/pattern",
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
              instancePath: instancePath + "/research/itemId",
              schemaPath: "urn:factory:common:ItemId:1/type",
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
        if (data10.traversalId !== undefined) {
          let data13 = data10.traversalId;
          if (typeof data13 === "string") {
            if (!pattern4.test(data13)) {
              const err39 = {
                instancePath: instancePath + "/research/traversalId",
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
              instancePath: instancePath + "/research/traversalId",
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
      } else {
        const err41 = {
          instancePath: instancePath + "/research",
          schemaPath: "#/properties/research/type",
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
    }
    if (data.review !== undefined) {
      let data14 = data.review;
      if (data14 && typeof data14 == "object" && !Array.isArray(data14)) {
        if (data14.baseRevision === undefined) {
          const err42 = {
            instancePath: instancePath + "/review",
            schemaPath: "#/properties/review/required",
            keyword: "required",
            params: { missingProperty: "baseRevision" },
            message: "must have required property '" + "baseRevision" + "'",
          };
          if (vErrors === null) {
            vErrors = [err42];
          } else {
            vErrors.push(err42);
          }
          errors++;
        }
        if (data14.diffDigest === undefined) {
          const err43 = {
            instancePath: instancePath + "/review",
            schemaPath: "#/properties/review/required",
            keyword: "required",
            params: { missingProperty: "diffDigest" },
            message: "must have required property '" + "diffDigest" + "'",
          };
          if (vErrors === null) {
            vErrors = [err43];
          } else {
            vErrors.push(err43);
          }
          errors++;
        }
        if (data14.journalId === undefined) {
          const err44 = {
            instancePath: instancePath + "/review",
            schemaPath: "#/properties/review/required",
            keyword: "required",
            params: { missingProperty: "journalId" },
            message: "must have required property '" + "journalId" + "'",
          };
          if (vErrors === null) {
            vErrors = [err44];
          } else {
            vErrors.push(err44);
          }
          errors++;
        }
        for (const key5 in data14) {
          if (!(key5 === "baseRevision" || key5 === "diffDigest" || key5 === "journalId")) {
            const err45 = {
              instancePath: instancePath + "/review",
              schemaPath: "#/properties/review/additionalProperties",
              keyword: "additionalProperties",
              params: { additionalProperty: key5 },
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
        if (data14.baseRevision !== undefined) {
          let data15 = data14.baseRevision;
          if (typeof data15 === "string") {
            if (!pattern104.test(data15)) {
              const err46 = {
                instancePath: instancePath + "/review/baseRevision",
                schemaPath: "#/properties/review/properties/baseRevision/pattern",
                keyword: "pattern",
                params: { pattern: "^([0-9a-f]{40}|[0-9a-f]{64})$" },
                message: 'must match pattern "' + "^([0-9a-f]{40}|[0-9a-f]{64})$" + '"',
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
              instancePath: instancePath + "/review/baseRevision",
              schemaPath: "#/properties/review/properties/baseRevision/type",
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
        if (data14.diffDigest !== undefined) {
          let data16 = data14.diffDigest;
          if (typeof data16 === "string") {
            if (!pattern10.test(data16)) {
              const err48 = {
                instancePath: instancePath + "/review/diffDigest",
                schemaPath: "urn:factory:common:Digest:1/pattern",
                keyword: "pattern",
                params: { pattern: "^sha256:[0-9a-f]{64}$" },
                message: 'must match pattern "' + "^sha256:[0-9a-f]{64}$" + '"',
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
              instancePath: instancePath + "/review/diffDigest",
              schemaPath: "urn:factory:common:Digest:1/type",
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
        if (data14.journalId !== undefined) {
          let data17 = data14.journalId;
          if (typeof data17 === "string") {
            if (!pattern119.test(data17)) {
              const err50 = {
                instancePath: instancePath + "/review/journalId",
                schemaPath: "#/properties/review/properties/journalId/pattern",
                keyword: "pattern",
                params: { pattern: "^journal-[0-9a-f]{64}$" },
                message: 'must match pattern "' + "^journal-[0-9a-f]{64}$" + '"',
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
              instancePath: instancePath + "/review/journalId",
              schemaPath: "#/properties/review/properties/journalId/type",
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
      } else {
        const err52 = {
          instancePath: instancePath + "/review",
          schemaPath: "#/properties/review/type",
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
    }
    if (data.model !== undefined) {
      let data18 = data.model;
      if (typeof data18 === "string") {
        if (func15(data18) < 1) {
          const err53 = {
            instancePath: instancePath + "/model",
            schemaPath: "#/properties/model/minLength",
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
          instancePath: instancePath + "/model",
          schemaPath: "#/properties/model/type",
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
    if (data.effort !== undefined) {
      let data19 = data.effort;
      if (typeof data19 === "string") {
        if (!pattern4.test(data19)) {
          const err55 = {
            instancePath: instancePath + "/effort",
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
          instancePath: instancePath + "/effort",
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
    if (data.sandboxImageDigest !== undefined) {
      let data20 = data.sandboxImageDigest;
      if (typeof data20 === "string") {
        if (!pattern10.test(data20)) {
          const err57 = {
            instancePath: instancePath + "/sandboxImageDigest",
            schemaPath: "urn:factory:common:Digest:1/pattern",
            keyword: "pattern",
            params: { pattern: "^sha256:[0-9a-f]{64}$" },
            message: 'must match pattern "' + "^sha256:[0-9a-f]{64}$" + '"',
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
          instancePath: instancePath + "/sandboxImageDigest",
          schemaPath: "urn:factory:common:Digest:1/type",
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
    if (data.skills !== undefined) {
      let data21 = data.skills;
      if (Array.isArray(data21)) {
        const len0 = data21.length;
        for (let i0 = 0; i0 < len0; i0++) {
          let data22 = data21[i0];
          if (data22 && typeof data22 == "object" && !Array.isArray(data22)) {
            if (data22.skillId === undefined) {
              const err59 = {
                instancePath: instancePath + "/skills/" + i0,
                schemaPath: "#/properties/skills/items/required",
                keyword: "required",
                params: { missingProperty: "skillId" },
                message: "must have required property '" + "skillId" + "'",
              };
              if (vErrors === null) {
                vErrors = [err59];
              } else {
                vErrors.push(err59);
              }
              errors++;
            }
            if (data22.digest === undefined) {
              const err60 = {
                instancePath: instancePath + "/skills/" + i0,
                schemaPath: "#/properties/skills/items/required",
                keyword: "required",
                params: { missingProperty: "digest" },
                message: "must have required property '" + "digest" + "'",
              };
              if (vErrors === null) {
                vErrors = [err60];
              } else {
                vErrors.push(err60);
              }
              errors++;
            }
            for (const key6 in data22) {
              if (!(key6 === "skillId" || key6 === "digest")) {
                const err61 = {
                  instancePath: instancePath + "/skills/" + i0,
                  schemaPath: "#/properties/skills/items/additionalProperties",
                  keyword: "additionalProperties",
                  params: { additionalProperty: key6 },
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
            if (data22.skillId !== undefined) {
              let data23 = data22.skillId;
              if (typeof data23 === "string") {
                if (!pattern4.test(data23)) {
                  const err62 = {
                    instancePath: instancePath + "/skills/" + i0 + "/skillId",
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
                  instancePath: instancePath + "/skills/" + i0 + "/skillId",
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
            if (data22.digest !== undefined) {
              let data24 = data22.digest;
              if (typeof data24 === "string") {
                if (!pattern10.test(data24)) {
                  const err64 = {
                    instancePath: instancePath + "/skills/" + i0 + "/digest",
                    schemaPath: "urn:factory:common:Digest:1/pattern",
                    keyword: "pattern",
                    params: { pattern: "^sha256:[0-9a-f]{64}$" },
                    message: 'must match pattern "' + "^sha256:[0-9a-f]{64}$" + '"',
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
                  instancePath: instancePath + "/skills/" + i0 + "/digest",
                  schemaPath: "urn:factory:common:Digest:1/type",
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
          } else {
            const err66 = {
              instancePath: instancePath + "/skills/" + i0,
              schemaPath: "#/properties/skills/items/type",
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
          instancePath: instancePath + "/skills",
          schemaPath: "#/properties/skills/type",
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
    if (data.rules !== undefined) {
      if (typeof data.rules !== "string") {
        const err68 = {
          instancePath: instancePath + "/rules",
          schemaPath: "#/properties/rules/type",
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
  validate63.errors = vErrors;
  return errors === 0;
}
validate63.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateMailboxWakeup = validate64;
const schema166 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:session:MailboxWakeup:1",
  title: "MailboxWakeup",
  $comment:
    "lifecycle: draft. The design names this shape without fields; the owning feature sets the final fields before it moves to published.",
  description:
    "The signal session.mailboxReady.v1: identifiers of the mailbox that has work, never content or authority.",
  type: "object",
  additionalProperties: false,
  required: ["projectId", "recipientAssignmentId"],
  properties: {
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    recipientAssignmentId: { $ref: "urn:factory:common:AssignmentId:1" },
    eventId: { $ref: "urn:factory:common:Id:1" },
  },
};
function validate64(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:session:MailboxWakeup:1" */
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
    if (data.recipientAssignmentId === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "recipientAssignmentId" },
        message: "must have required property '" + "recipientAssignmentId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "projectId" || key0 === "recipientAssignmentId" || key0 === "eventId")) {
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
        if (!pattern4.test(data0)) {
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
    if (data.recipientAssignmentId !== undefined) {
      let data1 = data.recipientAssignmentId;
      if (typeof data1 === "string") {
        if (!pattern4.test(data1)) {
          const err5 = {
            instancePath: instancePath + "/recipientAssignmentId",
            schemaPath: "urn:factory:common:AssignmentId:1/pattern",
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
          instancePath: instancePath + "/recipientAssignmentId",
          schemaPath: "urn:factory:common:AssignmentId:1/type",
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
    if (data.eventId !== undefined) {
      let data2 = data.eventId;
      if (typeof data2 === "string") {
        if (!pattern4.test(data2)) {
          const err7 = {
            instancePath: instancePath + "/eventId",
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
          instancePath: instancePath + "/eventId",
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
  validate64.errors = vErrors;
  return errors === 0;
}
validate64.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validatePrepareCommitRequest = validate65;
const schema170 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:session:PrepareCommitRequest:1",
  title: "PrepareCommitRequest",
  $comment: "lifecycle: draft.",
  description:
    "Verify the live reservation before replay. Return the first command on an identical retry under the same logical turn and fence. Changed input for that pair conflicts. After adoption keep the turn and its checkpoint ID, issue the command under the new fence and reject the old fence with attempt_superseded. After ingestion verify the sealed completion, original batch, workspace, consumed deliveries, staged requests and accepted evidence. Use journalRef as outcomeRef. Recheck the seal and authorization at commit.",
  type: "object",
  additionalProperties: false,
  required: ["logicalTurn", "fence", "batchId", "journalRef", "journalDigest"],
  properties: {
    logicalTurn: { $ref: "urn:factory:common:LogicalTurn:1" },
    fence: { $ref: "urn:factory:common:Fence:1" },
    batchId: { $ref: "urn:factory:common:Id:1" },
    journalRef: { $ref: "urn:factory:common:Id:1" },
    journalDigest: { $ref: "urn:factory:common:Digest:1", "x-factory-digest": "bytes" },
  },
};
function validate65(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:session:PrepareCommitRequest:1" */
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
    if (data.fence === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "fence" },
        message: "must have required property '" + "fence" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.batchId === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "batchId" },
        message: "must have required property '" + "batchId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.journalRef === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "journalRef" },
        message: "must have required property '" + "journalRef" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.journalDigest === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "journalDigest" },
        message: "must have required property '" + "journalDigest" + "'",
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
          key0 === "logicalTurn" ||
          key0 === "fence" ||
          key0 === "batchId" ||
          key0 === "journalRef" ||
          key0 === "journalDigest"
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
    if (data.logicalTurn !== undefined) {
      if (
        !validate30(data.logicalTurn, {
          instancePath: instancePath + "/logicalTurn",
          parentData: data,
          parentDataProperty: "logicalTurn",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate30.errors : vErrors.concat(validate30.errors);
        errors = vErrors.length;
      }
    }
    if (data.fence !== undefined) {
      if (
        !validate23(data.fence, {
          instancePath: instancePath + "/fence",
          parentData: data,
          parentDataProperty: "fence",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate23.errors : vErrors.concat(validate23.errors);
        errors = vErrors.length;
      }
    }
    if (data.batchId !== undefined) {
      let data2 = data.batchId;
      if (typeof data2 === "string") {
        if (!pattern4.test(data2)) {
          const err6 = {
            instancePath: instancePath + "/batchId",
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
          instancePath: instancePath + "/batchId",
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
    if (data.journalRef !== undefined) {
      let data3 = data.journalRef;
      if (typeof data3 === "string") {
        if (!pattern4.test(data3)) {
          const err8 = {
            instancePath: instancePath + "/journalRef",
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
          instancePath: instancePath + "/journalRef",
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
    if (data.journalDigest !== undefined) {
      let data4 = data.journalDigest;
      if (typeof data4 === "string") {
        if (!pattern10.test(data4)) {
          const err10 = {
            instancePath: instancePath + "/journalDigest",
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
          instancePath: instancePath + "/journalDigest",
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
  validate65.errors = vErrors;
  return errors === 0;
}
validate65.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateProvisionDisposition = validate68;
const schema174 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:session:ProvisionDisposition:1",
  title: "ProvisionDisposition",
  $comment: "lifecycle: draft.",
  description:
    "A prepared session echoes the launch fence and returns only the digest of the host-generated token. Control binds it before launch. A lost secret requires a new attempt. cliDigest identifies the host executable and sandboxImageDigest identifies the workspace image.",
  type: "object",
  discriminator: { propertyName: "variant" },
  oneOf: [
    {
      type: "object",
      additionalProperties: false,
      required: [
        "variant",
        "fence",
        "sessionId",
        "credentialProbe",
        "credentialIsolationEvidenceRef",
        "adapterVersion",
        "cliVersion",
        "cliDigest",
        "sandboxImageDigest",
        "tokenHash",
      ],
      properties: {
        variant: { const: "ready" },
        fence: { $ref: "urn:factory:common:Fence:1" },
        sessionId: { $ref: "urn:factory:common:Id:1" },
        credentialProbe: { const: "isolated" },
        credentialIsolationEvidenceRef: { $ref: "urn:factory:common:Id:1" },
        adapterVersion: { $ref: "urn:factory:common:Id:1" },
        cliVersion: { $ref: "urn:factory:common:Id:1" },
        cliDigest: { $ref: "urn:factory:common:Digest:1", "x-factory-digest": "bytes" },
        sandboxImageDigest: { $ref: "urn:factory:common:Digest:1", "x-factory-digest": "bytes" },
        tokenHash: { $ref: "urn:factory:common:Digest:1", "x-factory-digest": "bytes" },
        nativeResume: { type: "boolean" },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "credentialIsolationEvidenceRef"],
      properties: {
        variant: { const: "auth_isolation_unsupported" },
        credentialIsolationEvidenceRef: { $ref: "urn:factory:common:Id:1" },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "failingCheck", "problem"],
      properties: {
        variant: { const: "provision_failed" },
        failingCheck: { type: "string", pattern: "^[a-z][a-z0-9_]{0,63}$" },
        problem: { $ref: "urn:factory:common:Problem:1" },
      },
    },
  ],
};
const schema183 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:Problem:1",
  title: "Problem",
  description:
    "A business error, served as application/problem+json (RFC 9457) and major-versioned with this family. Its type, title, status, code, retryable and correlationId members mean what they mean in the frozen BootstrapProblem, whose open code takes every ProblemCode, so a client of any age reads that core (decodeProblemCore in src/problems.ts). Text that may hold user data travels only in message, as labelled Content.",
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
      description: "The HTTP status the code maps to, and the status of the response that carries it.",
      type: "integer",
      minimum: 400,
      maximum: 599,
    },
    code: { $ref: "urn:factory:common:ProblemCode:1" },
    retryable: { type: "boolean" },
    correlationId: { $ref: "urn:factory:common:Id:1" },
    message: { $ref: "urn:factory:common:ContentOfText:1" },
    currentRevision: { $ref: "urn:factory:common:Id:1" },
    retryAfterMs: { type: "integer", minimum: 0, maximum: 9007199254740991 },
    recovery: {
      description: "What the caller may do next.",
      type: "object",
      additionalProperties: false,
      required: ["kind"],
      properties: {
        kind: { type: "string", pattern: "^[a-z][a-z0-9_]{0,63}$" },
        permittedAction: { type: "string", pattern: "^[a-z][a-z0-9_]{0,63}$" },
        reference: { $ref: "urn:factory:common:Id:1" },
      },
    },
  },
};
const schema184 = {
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
    "UNVERIFIED_CLOSING_EVIDENCE",
    "validator_pending",
    "turn_lost",
  ],
};
const formats12 = req0.uri;
const pattern146 = new RegExp("^urn:factory:problem:[A-Za-z][A-Za-z0-9_]{0,63}$", "u");
const schema186 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:ContentOfText:1",
  title: "ContentOfText",
  description:
    "The envelope of every contract that carries content: the value inline or by reference, with its labels, provenance and disclosure scope. A template: a field uses it as x-factory-generic { of: Content, arg: <id> }.",
  type: "object",
  additionalProperties: false,
  required: ["schemaId", "value", "labels", "provenanceRef", "disclosureScopeRef"],
  properties: {
    schemaId: {
      description: "The schema of the content, inline or referenced; each instance pins it to its argument.",
      const: "urn:factory:common:Text:1",
    },
    value: {
      type: "object",
      discriminator: { propertyName: "variant" },
      oneOf: [
        {
          type: "object",
          additionalProperties: false,
          required: ["variant", "data"],
          properties: { variant: { const: "inline" }, data: { $ref: "urn:factory:common:Text:1" } },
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
                schemaId: { const: "urn:factory:common:Text:1" },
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
const schema187 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:Text:1",
  title: "Text",
  description: "Human-readable text. A field that carries it as content instantiates Content with it as the argument.",
  type: "string",
};
const schema192 = {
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
function validate72(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:common:Labels:1" */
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
  validate72.errors = vErrors;
  return errors === 0;
}
validate72.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
function validate71(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:common:ContentOfText:1" */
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
      if ("urn:factory:common:Text:1" !== data.schemaId) {
        const err6 = {
          instancePath: instancePath + "/schemaId",
          schemaPath: "#/properties/schemaId/const",
          keyword: "const",
          params: { allowedValue: "urn:factory:common:Text:1" },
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
                if (typeof data1.data !== "string") {
                  const err11 = {
                    instancePath: instancePath + "/value/data",
                    schemaPath: "urn:factory:common:Text:1/type",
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
                instancePath: instancePath + "/value",
                schemaPath: "#/properties/value/oneOf/0/type",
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
          } else if (tag0 === "ref") {
            if (data1 && typeof data1 == "object" && !Array.isArray(data1)) {
              if (data1.variant === undefined) {
                const err13 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/properties/value/oneOf/1/required",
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
              if (data1.ref === undefined) {
                const err14 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/properties/value/oneOf/1/required",
                  keyword: "required",
                  params: { missingProperty: "ref" },
                  message: "must have required property '" + "ref" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err14];
                } else {
                  vErrors.push(err14);
                }
                errors++;
              }
              for (const key2 in data1) {
                if (!(key2 === "variant" || key2 === "ref")) {
                  const err15 = {
                    instancePath: instancePath + "/value",
                    schemaPath: "#/properties/value/oneOf/1/additionalProperties",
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
              if (data1.variant !== undefined) {
                if ("ref" !== data1.variant) {
                  const err16 = {
                    instancePath: instancePath + "/value/variant",
                    schemaPath: "#/properties/value/oneOf/1/properties/variant/const",
                    keyword: "const",
                    params: { allowedValue: "ref" },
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
              if (data1.ref !== undefined) {
                let data5 = data1.ref;
                if (data5 && typeof data5 == "object" && !Array.isArray(data5)) {
                  if (data5.projectId === undefined) {
                    const err17 = {
                      instancePath: instancePath + "/value/ref",
                      schemaPath: "#/properties/value/oneOf/1/properties/ref/required",
                      keyword: "required",
                      params: { missingProperty: "projectId" },
                      message: "must have required property '" + "projectId" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err17];
                    } else {
                      vErrors.push(err17);
                    }
                    errors++;
                  }
                  if (data5.kind === undefined) {
                    const err18 = {
                      instancePath: instancePath + "/value/ref",
                      schemaPath: "#/properties/value/oneOf/1/properties/ref/required",
                      keyword: "required",
                      params: { missingProperty: "kind" },
                      message: "must have required property '" + "kind" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err18];
                    } else {
                      vErrors.push(err18);
                    }
                    errors++;
                  }
                  if (data5.id === undefined) {
                    const err19 = {
                      instancePath: instancePath + "/value/ref",
                      schemaPath: "#/properties/value/oneOf/1/properties/ref/required",
                      keyword: "required",
                      params: { missingProperty: "id" },
                      message: "must have required property '" + "id" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err19];
                    } else {
                      vErrors.push(err19);
                    }
                    errors++;
                  }
                  if (data5.schemaId === undefined) {
                    const err20 = {
                      instancePath: instancePath + "/value/ref",
                      schemaPath: "#/properties/value/oneOf/1/properties/ref/required",
                      keyword: "required",
                      params: { missingProperty: "schemaId" },
                      message: "must have required property '" + "schemaId" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err20];
                    } else {
                      vErrors.push(err20);
                    }
                    errors++;
                  }
                  if (data5.labels === undefined) {
                    const err21 = {
                      instancePath: instancePath + "/value/ref",
                      schemaPath: "#/properties/value/oneOf/1/properties/ref/required",
                      keyword: "required",
                      params: { missingProperty: "labels" },
                      message: "must have required property '" + "labels" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err21];
                    } else {
                      vErrors.push(err21);
                    }
                    errors++;
                  }
                  if (data5.provenanceRef === undefined) {
                    const err22 = {
                      instancePath: instancePath + "/value/ref",
                      schemaPath: "#/properties/value/oneOf/1/properties/ref/required",
                      keyword: "required",
                      params: { missingProperty: "provenanceRef" },
                      message: "must have required property '" + "provenanceRef" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err22];
                    } else {
                      vErrors.push(err22);
                    }
                    errors++;
                  }
                  for (const key3 in data5) {
                    if (!func1.call(schema186.properties.value.oneOf[1].properties.ref.properties, key3)) {
                      const err23 = {
                        instancePath: instancePath + "/value/ref",
                        schemaPath: "#/properties/value/oneOf/1/properties/ref/additionalProperties",
                        keyword: "additionalProperties",
                        params: { additionalProperty: key3 },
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
                  if (data5.projectId !== undefined) {
                    let data6 = data5.projectId;
                    if (typeof data6 === "string") {
                      if (!pattern4.test(data6)) {
                        const err24 = {
                          instancePath: instancePath + "/value/ref/projectId",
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
                        instancePath: instancePath + "/value/ref/projectId",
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
                  if (data5.kind !== undefined) {
                    let data7 = data5.kind;
                    if (typeof data7 === "string") {
                      if (!pattern73.test(data7)) {
                        const err26 = {
                          instancePath: instancePath + "/value/ref/kind",
                          schemaPath: "#/properties/value/oneOf/1/properties/ref/properties/kind/pattern",
                          keyword: "pattern",
                          params: { pattern: "^[a-z][a-z0-9_]{0,63}$" },
                          message: 'must match pattern "' + "^[a-z][a-z0-9_]{0,63}$" + '"',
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
                        instancePath: instancePath + "/value/ref/kind",
                        schemaPath: "#/properties/value/oneOf/1/properties/ref/properties/kind/type",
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
                  if (data5.id !== undefined) {
                    let data8 = data5.id;
                    if (typeof data8 === "string") {
                      if (!pattern4.test(data8)) {
                        const err28 = {
                          instancePath: instancePath + "/value/ref/id",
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
                        instancePath: instancePath + "/value/ref/id",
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
                  if (data5.revision !== undefined) {
                    let data9 = data5.revision;
                    if (typeof data9 === "string") {
                      if (!pattern4.test(data9)) {
                        const err30 = {
                          instancePath: instancePath + "/value/ref/revision",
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
                        instancePath: instancePath + "/value/ref/revision",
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
                  if (data5.digest !== undefined) {
                    let data10 = data5.digest;
                    if (typeof data10 === "string") {
                      if (!pattern10.test(data10)) {
                        const err32 = {
                          instancePath: instancePath + "/value/ref/digest",
                          schemaPath: "urn:factory:common:Digest:1/pattern",
                          keyword: "pattern",
                          params: { pattern: "^sha256:[0-9a-f]{64}$" },
                          message: 'must match pattern "' + "^sha256:[0-9a-f]{64}$" + '"',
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
                        instancePath: instancePath + "/value/ref/digest",
                        schemaPath: "urn:factory:common:Digest:1/type",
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
                  if (data5.schemaId !== undefined) {
                    if ("urn:factory:common:Text:1" !== data5.schemaId) {
                      const err34 = {
                        instancePath: instancePath + "/value/ref/schemaId",
                        schemaPath: "#/properties/value/oneOf/1/properties/ref/properties/schemaId/const",
                        keyword: "const",
                        params: { allowedValue: "urn:factory:common:Text:1" },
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
                  if (data5.labels !== undefined) {
                    if (
                      !validate72(data5.labels, {
                        instancePath: instancePath + "/value/ref/labels",
                        parentData: data5,
                        parentDataProperty: "labels",
                        rootData,
                        dynamicAnchors,
                      })
                    ) {
                      vErrors = vErrors === null ? validate72.errors : vErrors.concat(validate72.errors);
                      errors = vErrors.length;
                    }
                  }
                  if (data5.provenanceRef !== undefined) {
                    let data13 = data5.provenanceRef;
                    if (typeof data13 === "string") {
                      if (!pattern4.test(data13)) {
                        const err35 = {
                          instancePath: instancePath + "/value/ref/provenanceRef",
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
                        instancePath: instancePath + "/value/ref/provenanceRef",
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
                  if (data5.released !== undefined) {
                    let data14 = data5.released;
                    if (typeof data14 === "string") {
                      if (!pattern4.test(data14)) {
                        const err37 = {
                          instancePath: instancePath + "/value/ref/released",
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
                        instancePath: instancePath + "/value/ref/released",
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
                    instancePath: instancePath + "/value/ref",
                    schemaPath: "#/properties/value/oneOf/1/properties/ref/type",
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
                instancePath: instancePath + "/value",
                schemaPath: "#/properties/value/oneOf/1/type",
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
            if (props0 !== true) {
              props0 = true;
            }
          } else {
            const err41 = {
              instancePath: instancePath + "/value",
              schemaPath: "#/properties/value/discriminator",
              keyword: "discriminator",
              params: { error: "mapping", tag: "variant", tagValue: tag0 },
              message: 'value of tag "variant" must be in oneOf',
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
            schemaPath: "#/properties/value/discriminator",
            keyword: "discriminator",
            params: { error: "tag", tag: "variant", tagValue: tag0 },
            message: 'tag "variant" must be string',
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
          instancePath: instancePath + "/value",
          schemaPath: "#/properties/value/type",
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
    if (data.labels !== undefined) {
      if (
        !validate72(data.labels, {
          instancePath: instancePath + "/labels",
          parentData: data,
          parentDataProperty: "labels",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate72.errors : vErrors.concat(validate72.errors);
        errors = vErrors.length;
      }
    }
    if (data.provenanceRef !== undefined) {
      let data16 = data.provenanceRef;
      if (typeof data16 === "string") {
        if (!pattern4.test(data16)) {
          const err44 = {
            instancePath: instancePath + "/provenanceRef",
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
          instancePath: instancePath + "/provenanceRef",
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
    if (data.disclosureScopeRef !== undefined) {
      let data17 = data.disclosureScopeRef;
      if (typeof data17 === "string") {
        if (!pattern4.test(data17)) {
          const err46 = {
            instancePath: instancePath + "/disclosureScopeRef",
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
          instancePath: instancePath + "/disclosureScopeRef",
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
    if (data.released !== undefined) {
      let data18 = data.released;
      if (typeof data18 === "string") {
        if (!pattern4.test(data18)) {
          const err48 = {
            instancePath: instancePath + "/released",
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
          instancePath: instancePath + "/released",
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
  } else {
    const err50 = {
      instancePath,
      schemaPath: "#/type",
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
  validate71.errors = vErrors;
  return errors === 0;
}
validate71.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
function validate70(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:common:Problem:1" */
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
      if (!func1.call(schema183.properties, key0)) {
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
        if (!pattern146.test(data0)) {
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
        if (!formats12(data0)) {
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
        if (func15(data1) > 200) {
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
        if (func15(data1) < 1) {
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
      if (typeof data3 !== "string") {
        const err16 = {
          instancePath: instancePath + "/code",
          schemaPath: "urn:factory:common:ProblemCode:1/type",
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
          data3 === "unauthenticated" ||
          data3 === "invalid_request" ||
          data3 === "IDEMPOTENCY_CONFLICT" ||
          data3 === "stale_revision" ||
          data3 === "attempt_superseded" ||
          data3 === "access_denied" ||
          data3 === "project_required" ||
          data3 === "unroutable" ||
          data3 === "client_too_old" ||
          data3 === "unsupported_version" ||
          data3 === "cursor_expired" ||
          data3 === "transcript_expired" ||
          data3 === "MIGRATION_REQUIRED" ||
          data3 === "runtime_revoked" ||
          data3 === "AUTH_ISOLATION_UNSUPPORTED" ||
          data3 === "quarantined" ||
          data3 === "redacted" ||
          data3 === "POLICY_STORE_UNAVAILABLE" ||
          data3 === "FORBIDDEN_AGENT_CONFIG_WRITE" ||
          data3 === "INVARIANT_FLOOR_VIOLATION" ||
          data3 === "PRIVILEGED_KEY_UNCITED" ||
          data3 === "SETTINGS_VALIDATION_FAILED" ||
          data3 === "EMPTY_ACTIVE_BINDING" ||
          data3 === "UNVERIFIED_CLOSING_EVIDENCE" ||
          data3 === "validator_pending" ||
          data3 === "turn_lost"
        )
      ) {
        const err17 = {
          instancePath: instancePath + "/code",
          schemaPath: "urn:factory:common:ProblemCode:1/enum",
          keyword: "enum",
          params: { allowedValues: schema184.enum },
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
        if (!pattern4.test(data5)) {
          const err19 = {
            instancePath: instancePath + "/correlationId",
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
          instancePath: instancePath + "/correlationId",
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
    if (data.message !== undefined) {
      if (
        !validate71(data.message, {
          instancePath: instancePath + "/message",
          parentData: data,
          parentDataProperty: "message",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate71.errors : vErrors.concat(validate71.errors);
        errors = vErrors.length;
      }
    }
    if (data.currentRevision !== undefined) {
      let data7 = data.currentRevision;
      if (typeof data7 === "string") {
        if (!pattern4.test(data7)) {
          const err21 = {
            instancePath: instancePath + "/currentRevision",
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
          instancePath: instancePath + "/currentRevision",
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
    if (data.retryAfterMs !== undefined) {
      let data8 = data.retryAfterMs;
      if (!(typeof data8 == "number" && !(data8 % 1) && !isNaN(data8) && isFinite(data8))) {
        const err23 = {
          instancePath: instancePath + "/retryAfterMs",
          schemaPath: "#/properties/retryAfterMs/type",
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
      if (typeof data8 == "number" && isFinite(data8)) {
        if (data8 > 9007199254740991 || isNaN(data8)) {
          const err24 = {
            instancePath: instancePath + "/retryAfterMs",
            schemaPath: "#/properties/retryAfterMs/maximum",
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
        if (data8 < 0 || isNaN(data8)) {
          const err25 = {
            instancePath: instancePath + "/retryAfterMs",
            schemaPath: "#/properties/retryAfterMs/minimum",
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
    if (data.recovery !== undefined) {
      let data9 = data.recovery;
      if (data9 && typeof data9 == "object" && !Array.isArray(data9)) {
        if (data9.kind === undefined) {
          const err26 = {
            instancePath: instancePath + "/recovery",
            schemaPath: "#/properties/recovery/required",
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
        for (const key1 in data9) {
          if (!(key1 === "kind" || key1 === "permittedAction" || key1 === "reference")) {
            const err27 = {
              instancePath: instancePath + "/recovery",
              schemaPath: "#/properties/recovery/additionalProperties",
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
        if (data9.kind !== undefined) {
          let data10 = data9.kind;
          if (typeof data10 === "string") {
            if (!pattern73.test(data10)) {
              const err28 = {
                instancePath: instancePath + "/recovery/kind",
                schemaPath: "#/properties/recovery/properties/kind/pattern",
                keyword: "pattern",
                params: { pattern: "^[a-z][a-z0-9_]{0,63}$" },
                message: 'must match pattern "' + "^[a-z][a-z0-9_]{0,63}$" + '"',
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
              instancePath: instancePath + "/recovery/kind",
              schemaPath: "#/properties/recovery/properties/kind/type",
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
        if (data9.permittedAction !== undefined) {
          let data11 = data9.permittedAction;
          if (typeof data11 === "string") {
            if (!pattern73.test(data11)) {
              const err30 = {
                instancePath: instancePath + "/recovery/permittedAction",
                schemaPath: "#/properties/recovery/properties/permittedAction/pattern",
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
              instancePath: instancePath + "/recovery/permittedAction",
              schemaPath: "#/properties/recovery/properties/permittedAction/type",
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
        if (data9.reference !== undefined) {
          let data12 = data9.reference;
          if (typeof data12 === "string") {
            if (!pattern4.test(data12)) {
              const err32 = {
                instancePath: instancePath + "/recovery/reference",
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
              instancePath: instancePath + "/recovery/reference",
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
          instancePath: instancePath + "/recovery",
          schemaPath: "#/properties/recovery/type",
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
  validate70.errors = vErrors;
  return errors === 0;
}
validate70.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
function validate68(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:session:ProvisionDisposition:1" */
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
      if (tag0 === "ready") {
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
          if (data.fence === undefined) {
            const err1 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "fence" },
              message: "must have required property '" + "fence" + "'",
            };
            if (vErrors === null) {
              vErrors = [err1];
            } else {
              vErrors.push(err1);
            }
            errors++;
          }
          if (data.sessionId === undefined) {
            const err2 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "sessionId" },
              message: "must have required property '" + "sessionId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err2];
            } else {
              vErrors.push(err2);
            }
            errors++;
          }
          if (data.credentialProbe === undefined) {
            const err3 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "credentialProbe" },
              message: "must have required property '" + "credentialProbe" + "'",
            };
            if (vErrors === null) {
              vErrors = [err3];
            } else {
              vErrors.push(err3);
            }
            errors++;
          }
          if (data.credentialIsolationEvidenceRef === undefined) {
            const err4 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "credentialIsolationEvidenceRef" },
              message: "must have required property '" + "credentialIsolationEvidenceRef" + "'",
            };
            if (vErrors === null) {
              vErrors = [err4];
            } else {
              vErrors.push(err4);
            }
            errors++;
          }
          if (data.adapterVersion === undefined) {
            const err5 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "adapterVersion" },
              message: "must have required property '" + "adapterVersion" + "'",
            };
            if (vErrors === null) {
              vErrors = [err5];
            } else {
              vErrors.push(err5);
            }
            errors++;
          }
          if (data.cliVersion === undefined) {
            const err6 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "cliVersion" },
              message: "must have required property '" + "cliVersion" + "'",
            };
            if (vErrors === null) {
              vErrors = [err6];
            } else {
              vErrors.push(err6);
            }
            errors++;
          }
          if (data.cliDigest === undefined) {
            const err7 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "cliDigest" },
              message: "must have required property '" + "cliDigest" + "'",
            };
            if (vErrors === null) {
              vErrors = [err7];
            } else {
              vErrors.push(err7);
            }
            errors++;
          }
          if (data.sandboxImageDigest === undefined) {
            const err8 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "sandboxImageDigest" },
              message: "must have required property '" + "sandboxImageDigest" + "'",
            };
            if (vErrors === null) {
              vErrors = [err8];
            } else {
              vErrors.push(err8);
            }
            errors++;
          }
          if (data.tokenHash === undefined) {
            const err9 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "tokenHash" },
              message: "must have required property '" + "tokenHash" + "'",
            };
            if (vErrors === null) {
              vErrors = [err9];
            } else {
              vErrors.push(err9);
            }
            errors++;
          }
          for (const key0 in data) {
            if (!func1.call(schema174.oneOf[0].properties, key0)) {
              const err10 = {
                instancePath,
                schemaPath: "#/oneOf/0/additionalProperties",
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
          if (data.variant !== undefined) {
            if ("ready" !== data.variant) {
              const err11 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/0/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "ready" },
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
          if (data.fence !== undefined) {
            if (
              !validate23(data.fence, {
                instancePath: instancePath + "/fence",
                parentData: data,
                parentDataProperty: "fence",
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate23.errors : vErrors.concat(validate23.errors);
              errors = vErrors.length;
            }
          }
          if (data.sessionId !== undefined) {
            let data2 = data.sessionId;
            if (typeof data2 === "string") {
              if (!pattern4.test(data2)) {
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
          if (data.credentialProbe !== undefined) {
            if ("isolated" !== data.credentialProbe) {
              const err14 = {
                instancePath: instancePath + "/credentialProbe",
                schemaPath: "#/oneOf/0/properties/credentialProbe/const",
                keyword: "const",
                params: { allowedValue: "isolated" },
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
          if (data.credentialIsolationEvidenceRef !== undefined) {
            let data4 = data.credentialIsolationEvidenceRef;
            if (typeof data4 === "string") {
              if (!pattern4.test(data4)) {
                const err15 = {
                  instancePath: instancePath + "/credentialIsolationEvidenceRef",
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
                instancePath: instancePath + "/credentialIsolationEvidenceRef",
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
          if (data.adapterVersion !== undefined) {
            let data5 = data.adapterVersion;
            if (typeof data5 === "string") {
              if (!pattern4.test(data5)) {
                const err17 = {
                  instancePath: instancePath + "/adapterVersion",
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
                instancePath: instancePath + "/adapterVersion",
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
          if (data.cliVersion !== undefined) {
            let data6 = data.cliVersion;
            if (typeof data6 === "string") {
              if (!pattern4.test(data6)) {
                const err19 = {
                  instancePath: instancePath + "/cliVersion",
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
                instancePath: instancePath + "/cliVersion",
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
          if (data.cliDigest !== undefined) {
            let data7 = data.cliDigest;
            if (typeof data7 === "string") {
              if (!pattern10.test(data7)) {
                const err21 = {
                  instancePath: instancePath + "/cliDigest",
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
                instancePath: instancePath + "/cliDigest",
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
          if (data.sandboxImageDigest !== undefined) {
            let data8 = data.sandboxImageDigest;
            if (typeof data8 === "string") {
              if (!pattern10.test(data8)) {
                const err23 = {
                  instancePath: instancePath + "/sandboxImageDigest",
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
                instancePath: instancePath + "/sandboxImageDigest",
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
          if (data.tokenHash !== undefined) {
            let data9 = data.tokenHash;
            if (typeof data9 === "string") {
              if (!pattern10.test(data9)) {
                const err25 = {
                  instancePath: instancePath + "/tokenHash",
                  schemaPath: "urn:factory:common:Digest:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^sha256:[0-9a-f]{64}$" },
                  message: 'must match pattern "' + "^sha256:[0-9a-f]{64}$" + '"',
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
                instancePath: instancePath + "/tokenHash",
                schemaPath: "urn:factory:common:Digest:1/type",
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
          if (data.nativeResume !== undefined) {
            if (typeof data.nativeResume !== "boolean") {
              const err27 = {
                instancePath: instancePath + "/nativeResume",
                schemaPath: "#/oneOf/0/properties/nativeResume/type",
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
        } else {
          const err28 = {
            instancePath,
            schemaPath: "#/oneOf/0/type",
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
        var props0 = true;
      } else if (tag0 === "auth_isolation_unsupported") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.variant === undefined) {
            const err29 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "variant" },
              message: "must have required property '" + "variant" + "'",
            };
            if (vErrors === null) {
              vErrors = [err29];
            } else {
              vErrors.push(err29);
            }
            errors++;
          }
          if (data.credentialIsolationEvidenceRef === undefined) {
            const err30 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "credentialIsolationEvidenceRef" },
              message: "must have required property '" + "credentialIsolationEvidenceRef" + "'",
            };
            if (vErrors === null) {
              vErrors = [err30];
            } else {
              vErrors.push(err30);
            }
            errors++;
          }
          for (const key1 in data) {
            if (!(key1 === "variant" || key1 === "credentialIsolationEvidenceRef")) {
              const err31 = {
                instancePath,
                schemaPath: "#/oneOf/1/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key1 },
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
            if ("auth_isolation_unsupported" !== data.variant) {
              const err32 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/1/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "auth_isolation_unsupported" },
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
          if (data.credentialIsolationEvidenceRef !== undefined) {
            let data12 = data.credentialIsolationEvidenceRef;
            if (typeof data12 === "string") {
              if (!pattern4.test(data12)) {
                const err33 = {
                  instancePath: instancePath + "/credentialIsolationEvidenceRef",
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
                instancePath: instancePath + "/credentialIsolationEvidenceRef",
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
            schemaPath: "#/oneOf/1/type",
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
      } else if (tag0 === "provision_failed") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.variant === undefined) {
            const err36 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
              keyword: "required",
              params: { missingProperty: "variant" },
              message: "must have required property '" + "variant" + "'",
            };
            if (vErrors === null) {
              vErrors = [err36];
            } else {
              vErrors.push(err36);
            }
            errors++;
          }
          if (data.failingCheck === undefined) {
            const err37 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
              keyword: "required",
              params: { missingProperty: "failingCheck" },
              message: "must have required property '" + "failingCheck" + "'",
            };
            if (vErrors === null) {
              vErrors = [err37];
            } else {
              vErrors.push(err37);
            }
            errors++;
          }
          if (data.problem === undefined) {
            const err38 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
              keyword: "required",
              params: { missingProperty: "problem" },
              message: "must have required property '" + "problem" + "'",
            };
            if (vErrors === null) {
              vErrors = [err38];
            } else {
              vErrors.push(err38);
            }
            errors++;
          }
          for (const key2 in data) {
            if (!(key2 === "variant" || key2 === "failingCheck" || key2 === "problem")) {
              const err39 = {
                instancePath,
                schemaPath: "#/oneOf/2/additionalProperties",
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
          if (data.variant !== undefined) {
            if ("provision_failed" !== data.variant) {
              const err40 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/2/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "provision_failed" },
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
          if (data.failingCheck !== undefined) {
            let data14 = data.failingCheck;
            if (typeof data14 === "string") {
              if (!pattern73.test(data14)) {
                const err41 = {
                  instancePath: instancePath + "/failingCheck",
                  schemaPath: "#/oneOf/2/properties/failingCheck/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[a-z][a-z0-9_]{0,63}$" },
                  message: 'must match pattern "' + "^[a-z][a-z0-9_]{0,63}$" + '"',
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
                instancePath: instancePath + "/failingCheck",
                schemaPath: "#/oneOf/2/properties/failingCheck/type",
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
          if (data.problem !== undefined) {
            if (
              !validate70(data.problem, {
                instancePath: instancePath + "/problem",
                parentData: data,
                parentDataProperty: "problem",
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate70.errors : vErrors.concat(validate70.errors);
              errors = vErrors.length;
            }
          }
        } else {
          const err43 = {
            instancePath,
            schemaPath: "#/oneOf/2/type",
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
  validate68.errors = vErrors;
  evaluated0.props = props0;
  return errors === 0;
}
validate68.evaluated = { dynamicProps: true, dynamicItems: false };
export const validateQuotaPollRequest = validate77;
const schema202 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:session:QuotaPollRequest:1",
  title: "QuotaPollRequest",
  $comment: "lifecycle: draft.",
  description:
    "Poll only the provider account authorized for this project and binding on the designated quota host. Verify the binding under workflow control. No slot or active attempt is required. Polling grants no access to run content.",
  type: "object",
  additionalProperties: false,
  required: ["projectId", "provider", "providerAccountRef"],
  properties: {
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    provider: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
    providerAccountRef: { $ref: "urn:factory:common:Id:1" },
  },
};
function validate77(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:session:QuotaPollRequest:1" */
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
    if (data.provider === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "provider" },
        message: "must have required property '" + "provider" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.providerAccountRef === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "providerAccountRef" },
        message: "must have required property '" + "providerAccountRef" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "projectId" || key0 === "provider" || key0 === "providerAccountRef")) {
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
    if (data.provider !== undefined) {
      let data1 = data.provider;
      if (typeof data1 === "string") {
        if (!pattern9.test(data1)) {
          const err6 = {
            instancePath: instancePath + "/provider",
            schemaPath: "#/properties/provider/pattern",
            keyword: "pattern",
            params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
            message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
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
          instancePath: instancePath + "/provider",
          schemaPath: "#/properties/provider/type",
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
    if (data.providerAccountRef !== undefined) {
      let data2 = data.providerAccountRef;
      if (typeof data2 === "string") {
        if (!pattern4.test(data2)) {
          const err8 = {
            instancePath: instancePath + "/providerAccountRef",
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
          instancePath: instancePath + "/providerAccountRef",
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
  validate77.errors = vErrors;
  return errors === 0;
}
validate77.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateReadTurnRequest = validate78;
const schema205 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:session:ReadTurnRequest:1",
  title: "ReadTurnRequest",
  $comment: "lifecycle: draft.",
  description:
    "Read the committed checkpoint for this logical turn. Never treat a staged request or host assertion as a committed observation.",
  type: "object",
  additionalProperties: false,
  required: ["logicalTurn", "checkpointId"],
  properties: {
    logicalTurn: { $ref: "urn:factory:common:LogicalTurn:1" },
    checkpointId: { $ref: "urn:factory:common:Id:1" },
  },
};
function validate78(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:session:ReadTurnRequest:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate78.evaluated;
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
    if (data.checkpointId === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "checkpointId" },
        message: "must have required property '" + "checkpointId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "logicalTurn" || key0 === "checkpointId")) {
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
        !validate30(data.logicalTurn, {
          instancePath: instancePath + "/logicalTurn",
          parentData: data,
          parentDataProperty: "logicalTurn",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate30.errors : vErrors.concat(validate30.errors);
        errors = vErrors.length;
      }
    }
    if (data.checkpointId !== undefined) {
      let data1 = data.checkpointId;
      if (typeof data1 === "string") {
        if (!pattern4.test(data1)) {
          const err3 = {
            instancePath: instancePath + "/checkpointId",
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
          instancePath: instancePath + "/checkpointId",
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
  validate78.errors = vErrors;
  return errors === 0;
}
validate78.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateReproductionRequest = validate80;
const schema207 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:session:ReproductionRequest:1",
  title: "ReproductionRequest",
  $comment: "lifecycle: draft.",
  description: "Run the one test sealed for this traversal on its original revision.",
  type: "object",
  additionalProperties: false,
  required: ["projectId", "itemId", "traversalId", "hostId", "repository", "resultDigest"],
  properties: {
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    itemId: { $ref: "urn:factory:common:ItemId:1" },
    traversalId: { $ref: "urn:factory:common:Id:1" },
    hostId: { $ref: "urn:factory:common:Id:1" },
    repository: { type: "string", pattern: "^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$" },
    resultDigest: { $ref: "urn:factory:common:Digest:1", "x-factory-digest": "canonical" },
  },
};
const pattern172 = new RegExp("^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$", "u");
function validate80(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:session:ReproductionRequest:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate80.evaluated;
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
    if (data.traversalId === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "traversalId" },
        message: "must have required property '" + "traversalId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.hostId === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "hostId" },
        message: "must have required property '" + "hostId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.repository === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "repository" },
        message: "must have required property '" + "repository" + "'",
      };
      if (vErrors === null) {
        vErrors = [err4];
      } else {
        vErrors.push(err4);
      }
      errors++;
    }
    if (data.resultDigest === undefined) {
      const err5 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "resultDigest" },
        message: "must have required property '" + "resultDigest" + "'",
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
          key0 === "itemId" ||
          key0 === "traversalId" ||
          key0 === "hostId" ||
          key0 === "repository" ||
          key0 === "resultDigest"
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
    if (data.itemId !== undefined) {
      let data1 = data.itemId;
      if (typeof data1 === "string") {
        if (!pattern4.test(data1)) {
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
    if (data.traversalId !== undefined) {
      let data2 = data.traversalId;
      if (typeof data2 === "string") {
        if (!pattern4.test(data2)) {
          const err11 = {
            instancePath: instancePath + "/traversalId",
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
          instancePath: instancePath + "/traversalId",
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
    if (data.hostId !== undefined) {
      let data3 = data.hostId;
      if (typeof data3 === "string") {
        if (!pattern4.test(data3)) {
          const err13 = {
            instancePath: instancePath + "/hostId",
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
          instancePath: instancePath + "/hostId",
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
    if (data.repository !== undefined) {
      let data4 = data.repository;
      if (typeof data4 === "string") {
        if (!pattern172.test(data4)) {
          const err15 = {
            instancePath: instancePath + "/repository",
            schemaPath: "#/properties/repository/pattern",
            keyword: "pattern",
            params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$" },
            message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$" + '"',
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
          instancePath: instancePath + "/repository",
          schemaPath: "#/properties/repository/type",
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
    if (data.resultDigest !== undefined) {
      let data5 = data.resultDigest;
      if (typeof data5 === "string") {
        if (!pattern10.test(data5)) {
          const err17 = {
            instancePath: instancePath + "/resultDigest",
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
          instancePath: instancePath + "/resultDigest",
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
  validate80.errors = vErrors;
  return errors === 0;
}
validate80.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateReviewAnswer = validate81;
const schema213 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:session:ReviewAnswer:1",
  title: "ReviewAnswer",
  $comment: "lifecycle: draft.",
  description:
    "The last message of an agent that reviews a finished change. It counts only if it names the commit and the diff that the run was started for, and if approve comes without a reason and ask_owner with at least one. Every text in it is the agent's own word.",
  type: "object",
  additionalProperties: false,
  required: ["schemaVersion", "headRevision", "diffDigest", "answer", "summary", "reasons", "lookedAt"],
  properties: {
    schemaVersion: { const: 1 },
    headRevision: { type: "string", pattern: "^([0-9a-f]{40}|[0-9a-f]{64})$" },
    diffDigest: { $ref: "urn:factory:common:Digest:1", "x-factory-digest": "bytes" },
    answer: { type: "string", enum: ["approve", "ask_owner"] },
    summary: { type: "string", minLength: 1, maxLength: 2000 },
    reasons: {
      type: "array",
      maxItems: 50,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["code", "text", "paths"],
        properties: {
          code: {
            type: "string",
            enum: [
              "not_the_ticket",
              "outside_ticket",
              "risky_behaviour",
              "weaker_test",
              "hard_to_undo",
              "private_text",
              "instructions_in_data",
              "unsure",
            ],
          },
          text: { type: "string", minLength: 1, maxLength: 2000 },
          paths: { type: "array", maxItems: 100, items: { type: "string", minLength: 1, maxLength: 1024 } },
        },
      },
    },
    lookedAt: { type: "array", maxItems: 100, items: { type: "string", minLength: 1, maxLength: 2000 } },
  },
};
function validate81(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:session:ReviewAnswer:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate81.evaluated;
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
    if (data.headRevision === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "headRevision" },
        message: "must have required property '" + "headRevision" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.diffDigest === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "diffDigest" },
        message: "must have required property '" + "diffDigest" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.answer === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "answer" },
        message: "must have required property '" + "answer" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.summary === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "summary" },
        message: "must have required property '" + "summary" + "'",
      };
      if (vErrors === null) {
        vErrors = [err4];
      } else {
        vErrors.push(err4);
      }
      errors++;
    }
    if (data.reasons === undefined) {
      const err5 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "reasons" },
        message: "must have required property '" + "reasons" + "'",
      };
      if (vErrors === null) {
        vErrors = [err5];
      } else {
        vErrors.push(err5);
      }
      errors++;
    }
    if (data.lookedAt === undefined) {
      const err6 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "lookedAt" },
        message: "must have required property '" + "lookedAt" + "'",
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
          key0 === "headRevision" ||
          key0 === "diffDigest" ||
          key0 === "answer" ||
          key0 === "summary" ||
          key0 === "reasons" ||
          key0 === "lookedAt"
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
    if (data.headRevision !== undefined) {
      let data1 = data.headRevision;
      if (typeof data1 === "string") {
        if (!pattern104.test(data1)) {
          const err9 = {
            instancePath: instancePath + "/headRevision",
            schemaPath: "#/properties/headRevision/pattern",
            keyword: "pattern",
            params: { pattern: "^([0-9a-f]{40}|[0-9a-f]{64})$" },
            message: 'must match pattern "' + "^([0-9a-f]{40}|[0-9a-f]{64})$" + '"',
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
          instancePath: instancePath + "/headRevision",
          schemaPath: "#/properties/headRevision/type",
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
    if (data.diffDigest !== undefined) {
      let data2 = data.diffDigest;
      if (typeof data2 === "string") {
        if (!pattern10.test(data2)) {
          const err11 = {
            instancePath: instancePath + "/diffDigest",
            schemaPath: "urn:factory:common:Digest:1/pattern",
            keyword: "pattern",
            params: { pattern: "^sha256:[0-9a-f]{64}$" },
            message: 'must match pattern "' + "^sha256:[0-9a-f]{64}$" + '"',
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
          instancePath: instancePath + "/diffDigest",
          schemaPath: "urn:factory:common:Digest:1/type",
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
    if (data.answer !== undefined) {
      let data3 = data.answer;
      if (typeof data3 !== "string") {
        const err13 = {
          instancePath: instancePath + "/answer",
          schemaPath: "#/properties/answer/type",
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
      if (!(data3 === "approve" || data3 === "ask_owner")) {
        const err14 = {
          instancePath: instancePath + "/answer",
          schemaPath: "#/properties/answer/enum",
          keyword: "enum",
          params: { allowedValues: schema213.properties.answer.enum },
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
    if (data.summary !== undefined) {
      let data4 = data.summary;
      if (typeof data4 === "string") {
        if (func15(data4) > 2000) {
          const err15 = {
            instancePath: instancePath + "/summary",
            schemaPath: "#/properties/summary/maxLength",
            keyword: "maxLength",
            params: { limit: 2000 },
            message: "must NOT have more than 2000 characters",
          };
          if (vErrors === null) {
            vErrors = [err15];
          } else {
            vErrors.push(err15);
          }
          errors++;
        }
        if (func15(data4) < 1) {
          const err16 = {
            instancePath: instancePath + "/summary",
            schemaPath: "#/properties/summary/minLength",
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
          instancePath: instancePath + "/summary",
          schemaPath: "#/properties/summary/type",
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
    if (data.reasons !== undefined) {
      let data5 = data.reasons;
      if (Array.isArray(data5)) {
        if (data5.length > 50) {
          const err18 = {
            instancePath: instancePath + "/reasons",
            schemaPath: "#/properties/reasons/maxItems",
            keyword: "maxItems",
            params: { limit: 50 },
            message: "must NOT have more than 50 items",
          };
          if (vErrors === null) {
            vErrors = [err18];
          } else {
            vErrors.push(err18);
          }
          errors++;
        }
        const len0 = data5.length;
        for (let i0 = 0; i0 < len0; i0++) {
          let data6 = data5[i0];
          if (data6 && typeof data6 == "object" && !Array.isArray(data6)) {
            if (data6.code === undefined) {
              const err19 = {
                instancePath: instancePath + "/reasons/" + i0,
                schemaPath: "#/properties/reasons/items/required",
                keyword: "required",
                params: { missingProperty: "code" },
                message: "must have required property '" + "code" + "'",
              };
              if (vErrors === null) {
                vErrors = [err19];
              } else {
                vErrors.push(err19);
              }
              errors++;
            }
            if (data6.text === undefined) {
              const err20 = {
                instancePath: instancePath + "/reasons/" + i0,
                schemaPath: "#/properties/reasons/items/required",
                keyword: "required",
                params: { missingProperty: "text" },
                message: "must have required property '" + "text" + "'",
              };
              if (vErrors === null) {
                vErrors = [err20];
              } else {
                vErrors.push(err20);
              }
              errors++;
            }
            if (data6.paths === undefined) {
              const err21 = {
                instancePath: instancePath + "/reasons/" + i0,
                schemaPath: "#/properties/reasons/items/required",
                keyword: "required",
                params: { missingProperty: "paths" },
                message: "must have required property '" + "paths" + "'",
              };
              if (vErrors === null) {
                vErrors = [err21];
              } else {
                vErrors.push(err21);
              }
              errors++;
            }
            for (const key1 in data6) {
              if (!(key1 === "code" || key1 === "text" || key1 === "paths")) {
                const err22 = {
                  instancePath: instancePath + "/reasons/" + i0,
                  schemaPath: "#/properties/reasons/items/additionalProperties",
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
            if (data6.code !== undefined) {
              let data7 = data6.code;
              if (typeof data7 !== "string") {
                const err23 = {
                  instancePath: instancePath + "/reasons/" + i0 + "/code",
                  schemaPath: "#/properties/reasons/items/properties/code/type",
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
                  data7 === "not_the_ticket" ||
                  data7 === "outside_ticket" ||
                  data7 === "risky_behaviour" ||
                  data7 === "weaker_test" ||
                  data7 === "hard_to_undo" ||
                  data7 === "private_text" ||
                  data7 === "instructions_in_data" ||
                  data7 === "unsure"
                )
              ) {
                const err24 = {
                  instancePath: instancePath + "/reasons/" + i0 + "/code",
                  schemaPath: "#/properties/reasons/items/properties/code/enum",
                  keyword: "enum",
                  params: { allowedValues: schema213.properties.reasons.items.properties.code.enum },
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
            if (data6.text !== undefined) {
              let data8 = data6.text;
              if (typeof data8 === "string") {
                if (func15(data8) > 2000) {
                  const err25 = {
                    instancePath: instancePath + "/reasons/" + i0 + "/text",
                    schemaPath: "#/properties/reasons/items/properties/text/maxLength",
                    keyword: "maxLength",
                    params: { limit: 2000 },
                    message: "must NOT have more than 2000 characters",
                  };
                  if (vErrors === null) {
                    vErrors = [err25];
                  } else {
                    vErrors.push(err25);
                  }
                  errors++;
                }
                if (func15(data8) < 1) {
                  const err26 = {
                    instancePath: instancePath + "/reasons/" + i0 + "/text",
                    schemaPath: "#/properties/reasons/items/properties/text/minLength",
                    keyword: "minLength",
                    params: { limit: 1 },
                    message: "must NOT have fewer than 1 characters",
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
                  instancePath: instancePath + "/reasons/" + i0 + "/text",
                  schemaPath: "#/properties/reasons/items/properties/text/type",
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
            if (data6.paths !== undefined) {
              let data9 = data6.paths;
              if (Array.isArray(data9)) {
                if (data9.length > 100) {
                  const err28 = {
                    instancePath: instancePath + "/reasons/" + i0 + "/paths",
                    schemaPath: "#/properties/reasons/items/properties/paths/maxItems",
                    keyword: "maxItems",
                    params: { limit: 100 },
                    message: "must NOT have more than 100 items",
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
                    if (func15(data10) > 1024) {
                      const err29 = {
                        instancePath: instancePath + "/reasons/" + i0 + "/paths/" + i1,
                        schemaPath: "#/properties/reasons/items/properties/paths/items/maxLength",
                        keyword: "maxLength",
                        params: { limit: 1024 },
                        message: "must NOT have more than 1024 characters",
                      };
                      if (vErrors === null) {
                        vErrors = [err29];
                      } else {
                        vErrors.push(err29);
                      }
                      errors++;
                    }
                    if (func15(data10) < 1) {
                      const err30 = {
                        instancePath: instancePath + "/reasons/" + i0 + "/paths/" + i1,
                        schemaPath: "#/properties/reasons/items/properties/paths/items/minLength",
                        keyword: "minLength",
                        params: { limit: 1 },
                        message: "must NOT have fewer than 1 characters",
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
                      instancePath: instancePath + "/reasons/" + i0 + "/paths/" + i1,
                      schemaPath: "#/properties/reasons/items/properties/paths/items/type",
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
                  instancePath: instancePath + "/reasons/" + i0 + "/paths",
                  schemaPath: "#/properties/reasons/items/properties/paths/type",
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
          } else {
            const err33 = {
              instancePath: instancePath + "/reasons/" + i0,
              schemaPath: "#/properties/reasons/items/type",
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
        }
      } else {
        const err34 = {
          instancePath: instancePath + "/reasons",
          schemaPath: "#/properties/reasons/type",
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
    if (data.lookedAt !== undefined) {
      let data11 = data.lookedAt;
      if (Array.isArray(data11)) {
        if (data11.length > 100) {
          const err35 = {
            instancePath: instancePath + "/lookedAt",
            schemaPath: "#/properties/lookedAt/maxItems",
            keyword: "maxItems",
            params: { limit: 100 },
            message: "must NOT have more than 100 items",
          };
          if (vErrors === null) {
            vErrors = [err35];
          } else {
            vErrors.push(err35);
          }
          errors++;
        }
        const len2 = data11.length;
        for (let i2 = 0; i2 < len2; i2++) {
          let data12 = data11[i2];
          if (typeof data12 === "string") {
            if (func15(data12) > 2000) {
              const err36 = {
                instancePath: instancePath + "/lookedAt/" + i2,
                schemaPath: "#/properties/lookedAt/items/maxLength",
                keyword: "maxLength",
                params: { limit: 2000 },
                message: "must NOT have more than 2000 characters",
              };
              if (vErrors === null) {
                vErrors = [err36];
              } else {
                vErrors.push(err36);
              }
              errors++;
            }
            if (func15(data12) < 1) {
              const err37 = {
                instancePath: instancePath + "/lookedAt/" + i2,
                schemaPath: "#/properties/lookedAt/items/minLength",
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
              instancePath: instancePath + "/lookedAt/" + i2,
              schemaPath: "#/properties/lookedAt/items/type",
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
          instancePath: instancePath + "/lookedAt",
          schemaPath: "#/properties/lookedAt/type",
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
  validate81.errors = vErrors;
  return errors === 0;
}
validate81.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateRunCommandSignal = validate82;
const schema215 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:session:RunCommandSignal:1",
  title: "RunCommandSignal",
  $comment: "lifecycle: draft.",
  description:
    "Forwards an authorized stop, cancel or resume with the owner's scoped commandKey. Only a non-command cancel carries causeRef instead. Exactly one identity is required. The optional reason references the recorded reason.",
  type: "object",
  additionalProperties: false,
  required: ["projectId", "kind"],
  properties: {
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    kind: { type: "string", enum: ["stop", "cancel", "resume"] },
    commandKey: { type: "string", format: "uuid" },
    causeRef: { $ref: "urn:factory:common:Id:1" },
    reason: { $ref: "urn:factory:common:Id:1" },
  },
};
const formats14 = req0.uuid;
function validate82(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:session:RunCommandSignal:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate82.evaluated;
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
    for (const key0 in data) {
      if (
        !(key0 === "projectId" || key0 === "kind" || key0 === "commandKey" || key0 === "causeRef" || key0 === "reason")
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
    if (data.projectId !== undefined) {
      let data0 = data.projectId;
      if (typeof data0 === "string") {
        if (!pattern4.test(data0)) {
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
    if (data.kind !== undefined) {
      let data1 = data.kind;
      if (typeof data1 !== "string") {
        const err5 = {
          instancePath: instancePath + "/kind",
          schemaPath: "#/properties/kind/type",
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
      if (!(data1 === "stop" || data1 === "cancel" || data1 === "resume")) {
        const err6 = {
          instancePath: instancePath + "/kind",
          schemaPath: "#/properties/kind/enum",
          keyword: "enum",
          params: { allowedValues: schema215.properties.kind.enum },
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
    if (data.commandKey !== undefined) {
      let data2 = data.commandKey;
      if (typeof data2 === "string") {
        if (!formats14(data2)) {
          const err7 = {
            instancePath: instancePath + "/commandKey",
            schemaPath: "#/properties/commandKey/format",
            keyword: "format",
            params: { format: "uuid" },
            message: 'must match format "' + "uuid" + '"',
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
          instancePath: instancePath + "/commandKey",
          schemaPath: "#/properties/commandKey/type",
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
    if (data.causeRef !== undefined) {
      let data3 = data.causeRef;
      if (typeof data3 === "string") {
        if (!pattern4.test(data3)) {
          const err9 = {
            instancePath: instancePath + "/causeRef",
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
          instancePath: instancePath + "/causeRef",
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
    if (data.reason !== undefined) {
      let data4 = data.reason;
      if (typeof data4 === "string") {
        if (!pattern4.test(data4)) {
          const err11 = {
            instancePath: instancePath + "/reason",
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
          instancePath: instancePath + "/reason",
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
  validate82.errors = vErrors;
  return errors === 0;
}
validate82.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateRunFence = validate83;
const schema219 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:session:RunFence:1",
  title: "RunFence",
  $comment:
    "lifecycle: draft. The design names this shape without fields; the owning feature sets the final fields before it moves to published.",
  description:
    "The signal session.runFenced.v1: fence the receiving run because its release was revoked, its run was contained, or its binding was removed with stop_now. The workflow ID names the run; causeRef names the revocation, containment or settings change.",
  type: "object",
  additionalProperties: false,
  required: ["projectId", "reason"],
  properties: {
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    reason: { $ref: "urn:factory:session:FenceReason:1" },
    causeRef: { $ref: "urn:factory:common:Id:1" },
  },
};
function validate83(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:session:RunFence:1" */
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
    if (data.reason === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "reason" },
        message: "must have required property '" + "reason" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "projectId" || key0 === "reason" || key0 === "causeRef")) {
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
        if (!pattern4.test(data0)) {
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
    if (data.reason !== undefined) {
      let data1 = data.reason;
      if (typeof data1 !== "string") {
        const err5 = {
          instancePath: instancePath + "/reason",
          schemaPath: "urn:factory:session:FenceReason:1/type",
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
      if (!(data1 === "revoked" || data1 === "contained" || data1 === "binding_removed")) {
        const err6 = {
          instancePath: instancePath + "/reason",
          schemaPath: "urn:factory:session:FenceReason:1/enum",
          keyword: "enum",
          params: { allowedValues: schema71.enum },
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
    if (data.causeRef !== undefined) {
      let data2 = data.causeRef;
      if (typeof data2 === "string") {
        if (!pattern4.test(data2)) {
          const err7 = {
            instancePath: instancePath + "/causeRef",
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
          instancePath: instancePath + "/causeRef",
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
  validate83.errors = vErrors;
  return errors === 0;
}
validate83.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateRunOutcome = validate84;
const schema223 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:session:RunOutcome:1",
  title: "RunOutcome",
  $comment:
    "lifecycle: draft. The design names this shape without fields; the owning feature sets the final fields before it moves to published.",
  description:
    "The result of session.RunWorkflow.v1: the run machine's final state. A stopped run is not final, so it is no outcome. Supersession with cause successor_started requires the distinct successorRunId confirmed by the owning WorkItemWorkflow. With cause failover_decided, omit successorRunId. The parent still owns starting the successor.",
  type: "object",
  discriminator: { propertyName: "variant" },
  oneOf: [
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "runId", "resultRef"],
      properties: {
        variant: { const: "completed" },
        runId: { $ref: "urn:factory:common:RunId:1" },
        resultRef: { $ref: "urn:factory:common:Id:1" },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "runId", "cause"],
      properties: {
        variant: { const: "failed" },
        runId: { $ref: "urn:factory:common:RunId:1" },
        cause: { type: "string", enum: ["recovery_exhausted", "provision_failed", "auth_isolation_unsupported"] },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "runId", "cause"],
      properties: {
        variant: { const: "superseded" },
        runId: { $ref: "urn:factory:common:RunId:1" },
        cause: { type: "string", enum: ["failover_decided", "successor_started"] },
        successorRunId: { $ref: "urn:factory:common:RunId:1" },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "runId"],
      properties: { variant: { const: "cancelled" }, runId: { $ref: "urn:factory:common:RunId:1" } },
    },
  ],
};
function validate84(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:session:RunOutcome:1" */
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
    const tag0 = data.variant;
    if (typeof tag0 == "string") {
      if (tag0 === "completed") {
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
          if (data.runId === undefined) {
            const err1 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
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
          if (data.resultRef === undefined) {
            const err2 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "resultRef" },
              message: "must have required property '" + "resultRef" + "'",
            };
            if (vErrors === null) {
              vErrors = [err2];
            } else {
              vErrors.push(err2);
            }
            errors++;
          }
          for (const key0 in data) {
            if (!(key0 === "variant" || key0 === "runId" || key0 === "resultRef")) {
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
            if ("completed" !== data.variant) {
              const err4 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/0/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "completed" },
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
          if (data.runId !== undefined) {
            let data1 = data.runId;
            if (typeof data1 === "string") {
              if (!pattern4.test(data1)) {
                const err5 = {
                  instancePath: instancePath + "/runId",
                  schemaPath: "urn:factory:common:RunId:1/pattern",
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
                instancePath: instancePath + "/runId",
                schemaPath: "urn:factory:common:RunId:1/type",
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
          if (data.resultRef !== undefined) {
            let data2 = data.resultRef;
            if (typeof data2 === "string") {
              if (!pattern4.test(data2)) {
                const err7 = {
                  instancePath: instancePath + "/resultRef",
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
                instancePath: instancePath + "/resultRef",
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
      } else if (tag0 === "failed") {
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
          if (data.runId === undefined) {
            const err11 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "runId" },
              message: "must have required property '" + "runId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err11];
            } else {
              vErrors.push(err11);
            }
            errors++;
          }
          if (data.cause === undefined) {
            const err12 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "cause" },
              message: "must have required property '" + "cause" + "'",
            };
            if (vErrors === null) {
              vErrors = [err12];
            } else {
              vErrors.push(err12);
            }
            errors++;
          }
          for (const key1 in data) {
            if (!(key1 === "variant" || key1 === "runId" || key1 === "cause")) {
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
            if ("failed" !== data.variant) {
              const err14 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/1/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "failed" },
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
          if (data.runId !== undefined) {
            let data4 = data.runId;
            if (typeof data4 === "string") {
              if (!pattern4.test(data4)) {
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
          if (data.cause !== undefined) {
            let data5 = data.cause;
            if (typeof data5 !== "string") {
              const err17 = {
                instancePath: instancePath + "/cause",
                schemaPath: "#/oneOf/1/properties/cause/type",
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
                data5 === "recovery_exhausted" ||
                data5 === "provision_failed" ||
                data5 === "auth_isolation_unsupported"
              )
            ) {
              const err18 = {
                instancePath: instancePath + "/cause",
                schemaPath: "#/oneOf/1/properties/cause/enum",
                keyword: "enum",
                params: { allowedValues: schema223.oneOf[1].properties.cause.enum },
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
      } else if (tag0 === "superseded") {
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
          if (data.runId === undefined) {
            const err21 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
              keyword: "required",
              params: { missingProperty: "runId" },
              message: "must have required property '" + "runId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err21];
            } else {
              vErrors.push(err21);
            }
            errors++;
          }
          if (data.cause === undefined) {
            const err22 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
              keyword: "required",
              params: { missingProperty: "cause" },
              message: "must have required property '" + "cause" + "'",
            };
            if (vErrors === null) {
              vErrors = [err22];
            } else {
              vErrors.push(err22);
            }
            errors++;
          }
          for (const key2 in data) {
            if (!(key2 === "variant" || key2 === "runId" || key2 === "cause" || key2 === "successorRunId")) {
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
            if ("superseded" !== data.variant) {
              const err24 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/2/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "superseded" },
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
          if (data.runId !== undefined) {
            let data7 = data.runId;
            if (typeof data7 === "string") {
              if (!pattern4.test(data7)) {
                const err25 = {
                  instancePath: instancePath + "/runId",
                  schemaPath: "urn:factory:common:RunId:1/pattern",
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
                instancePath: instancePath + "/runId",
                schemaPath: "urn:factory:common:RunId:1/type",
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
          if (data.cause !== undefined) {
            let data8 = data.cause;
            if (typeof data8 !== "string") {
              const err27 = {
                instancePath: instancePath + "/cause",
                schemaPath: "#/oneOf/2/properties/cause/type",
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
            if (!(data8 === "failover_decided" || data8 === "successor_started")) {
              const err28 = {
                instancePath: instancePath + "/cause",
                schemaPath: "#/oneOf/2/properties/cause/enum",
                keyword: "enum",
                params: { allowedValues: schema223.oneOf[2].properties.cause.enum },
                message: "must be equal to one of the allowed values",
              };
              if (vErrors === null) {
                vErrors = [err28];
              } else {
                vErrors.push(err28);
              }
              errors++;
            }
          }
          if (data.successorRunId !== undefined) {
            let data9 = data.successorRunId;
            if (typeof data9 === "string") {
              if (!pattern4.test(data9)) {
                const err29 = {
                  instancePath: instancePath + "/successorRunId",
                  schemaPath: "urn:factory:common:RunId:1/pattern",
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
                instancePath: instancePath + "/successorRunId",
                schemaPath: "urn:factory:common:RunId:1/type",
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
            instancePath,
            schemaPath: "#/oneOf/2/type",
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
      } else if (tag0 === "cancelled") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.variant === undefined) {
            const err32 = {
              instancePath,
              schemaPath: "#/oneOf/3/required",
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
          if (data.runId === undefined) {
            const err33 = {
              instancePath,
              schemaPath: "#/oneOf/3/required",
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
          for (const key3 in data) {
            if (!(key3 === "variant" || key3 === "runId")) {
              const err34 = {
                instancePath,
                schemaPath: "#/oneOf/3/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key3 },
                message: "must NOT have additional properties",
              };
              if (vErrors === null) {
                vErrors = [err34];
              } else {
                vErrors.push(err34);
              }
              errors++;
            }
          }
          if (data.variant !== undefined) {
            if ("cancelled" !== data.variant) {
              const err35 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/3/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "cancelled" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err35];
              } else {
                vErrors.push(err35);
              }
              errors++;
            }
          }
          if (data.runId !== undefined) {
            let data11 = data.runId;
            if (typeof data11 === "string") {
              if (!pattern4.test(data11)) {
                const err36 = {
                  instancePath: instancePath + "/runId",
                  schemaPath: "urn:factory:common:RunId:1/pattern",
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
                instancePath: instancePath + "/runId",
                schemaPath: "urn:factory:common:RunId:1/type",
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
            instancePath,
            schemaPath: "#/oneOf/3/type",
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
      } else {
        const err39 = {
          instancePath,
          schemaPath: "#/discriminator",
          keyword: "discriminator",
          params: { error: "mapping", tag: "variant", tagValue: tag0 },
          message: 'value of tag "variant" must be in oneOf',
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
        instancePath,
        schemaPath: "#/discriminator",
        keyword: "discriminator",
        params: { error: "tag", tag: "variant", tagValue: tag0 },
        message: 'tag "variant" must be string',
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
      schemaPath: "#/type",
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
  validate84.errors = vErrors;
  evaluated0.props = props0;
  return errors === 0;
}
validate84.evaluated = { dynamicProps: true, dynamicItems: false };
export const validateRunStart = validate85;
const schema230 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:session:RunStart:1",
  title: "RunStart",
  $comment: "lifecycle: draft.",
  description:
    "Request either an exact provider and profileId or the role whose binding to resolve. Control checks the request against the recorded assignment and runtime selection. A successor identifies its predecessor. Allocate fresh attempt and session IDs deterministically in workflow history. A native resume keeps the original session ID. This contract does not authorize native transfer across runs. Such a transfer requires a verified predecessor link. Without one, use fresh failover.",
  type: "object",
  additionalProperties: false,
  required: ["projectId", "itemId", "traversalId", "assignmentId", "runId", "roleMode", "purpose", "stageRuntime"],
  properties: {
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    itemId: { $ref: "urn:factory:common:ItemId:1" },
    traversalId: { $ref: "urn:factory:common:Id:1" },
    assignmentId: { $ref: "urn:factory:common:AssignmentId:1" },
    runId: { $ref: "urn:factory:common:RunId:1" },
    role: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
    provider: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
    profileId: { $ref: "urn:factory:common:Id:1" },
    roleMode: { type: "string", enum: ["default", "code", "web"] },
    purpose: { type: "string", enum: ["standard", "released_question", "check_in_validator"] },
    stageRuntime: { $ref: "urn:factory:releases:StageRuntime:1" },
    predecessor: {
      type: "object",
      additionalProperties: false,
      required: ["runId", "reason"],
      properties: {
        runId: { $ref: "urn:factory:common:RunId:1" },
        reason: { type: "string", enum: ["redirect", "failover", "revoke", "resume"] },
      },
    },
  },
};
const schema237 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:releases:StageRuntime:1",
  title: "StageRuntime",
  description:
    "The runtime selection persisted for one stage traversal, keyed by (projectId, itemId, traversalId). Parallel assignments, retries and failover use eligible profiles from this recorded set; a rework re-entry is a new traversal with a new selection.",
  type: "object",
  additionalProperties: false,
  required: [
    "projectId",
    "itemId",
    "traversalId",
    "itemManifestRef",
    "runtimeManifestRef",
    "selectionRevision",
    "settingsSnapshotRef",
    "compatibilityEvidenceRef",
  ],
  properties: {
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    itemId: { $ref: "urn:factory:common:ItemId:1" },
    traversalId: { $ref: "urn:factory:common:Id:1" },
    itemManifestRef: { $ref: "urn:factory:common:Id:1" },
    runtimeManifestRef: { $ref: "urn:factory:common:Id:1" },
    selectionRevision: { type: "integer", minimum: 0, maximum: 9007199254740991 },
    settingsSnapshotRef: { $ref: "urn:factory:common:Id:1" },
    compatibilityEvidenceRef: { $ref: "urn:factory:common:Id:1" },
  },
};
function validate86(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:releases:StageRuntime:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate86.evaluated;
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
    if (data.traversalId === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "traversalId" },
        message: "must have required property '" + "traversalId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.itemManifestRef === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "itemManifestRef" },
        message: "must have required property '" + "itemManifestRef" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.runtimeManifestRef === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "runtimeManifestRef" },
        message: "must have required property '" + "runtimeManifestRef" + "'",
      };
      if (vErrors === null) {
        vErrors = [err4];
      } else {
        vErrors.push(err4);
      }
      errors++;
    }
    if (data.selectionRevision === undefined) {
      const err5 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "selectionRevision" },
        message: "must have required property '" + "selectionRevision" + "'",
      };
      if (vErrors === null) {
        vErrors = [err5];
      } else {
        vErrors.push(err5);
      }
      errors++;
    }
    if (data.settingsSnapshotRef === undefined) {
      const err6 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "settingsSnapshotRef" },
        message: "must have required property '" + "settingsSnapshotRef" + "'",
      };
      if (vErrors === null) {
        vErrors = [err6];
      } else {
        vErrors.push(err6);
      }
      errors++;
    }
    if (data.compatibilityEvidenceRef === undefined) {
      const err7 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "compatibilityEvidenceRef" },
        message: "must have required property '" + "compatibilityEvidenceRef" + "'",
      };
      if (vErrors === null) {
        vErrors = [err7];
      } else {
        vErrors.push(err7);
      }
      errors++;
    }
    for (const key0 in data) {
      if (
        !(
          key0 === "projectId" ||
          key0 === "itemId" ||
          key0 === "traversalId" ||
          key0 === "itemManifestRef" ||
          key0 === "runtimeManifestRef" ||
          key0 === "selectionRevision" ||
          key0 === "settingsSnapshotRef" ||
          key0 === "compatibilityEvidenceRef"
        )
      ) {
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
    if (data.projectId !== undefined) {
      let data0 = data.projectId;
      if (typeof data0 === "string") {
        if (!pattern4.test(data0)) {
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
      let data1 = data.itemId;
      if (typeof data1 === "string") {
        if (!pattern4.test(data1)) {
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
      let data2 = data.traversalId;
      if (typeof data2 === "string") {
        if (!pattern4.test(data2)) {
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
    if (data.itemManifestRef !== undefined) {
      let data3 = data.itemManifestRef;
      if (typeof data3 === "string") {
        if (!pattern4.test(data3)) {
          const err15 = {
            instancePath: instancePath + "/itemManifestRef",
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
          instancePath: instancePath + "/itemManifestRef",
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
    if (data.runtimeManifestRef !== undefined) {
      let data4 = data.runtimeManifestRef;
      if (typeof data4 === "string") {
        if (!pattern4.test(data4)) {
          const err17 = {
            instancePath: instancePath + "/runtimeManifestRef",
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
          instancePath: instancePath + "/runtimeManifestRef",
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
    if (data.selectionRevision !== undefined) {
      let data5 = data.selectionRevision;
      if (!(typeof data5 == "number" && !(data5 % 1) && !isNaN(data5) && isFinite(data5))) {
        const err19 = {
          instancePath: instancePath + "/selectionRevision",
          schemaPath: "#/properties/selectionRevision/type",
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
            instancePath: instancePath + "/selectionRevision",
            schemaPath: "#/properties/selectionRevision/maximum",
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
        if (data5 < 0 || isNaN(data5)) {
          const err21 = {
            instancePath: instancePath + "/selectionRevision",
            schemaPath: "#/properties/selectionRevision/minimum",
            keyword: "minimum",
            params: { comparison: ">=", limit: 0 },
            message: "must be >= 0",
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
    if (data.settingsSnapshotRef !== undefined) {
      let data6 = data.settingsSnapshotRef;
      if (typeof data6 === "string") {
        if (!pattern4.test(data6)) {
          const err22 = {
            instancePath: instancePath + "/settingsSnapshotRef",
            schemaPath: "urn:factory:common:Id:1/pattern",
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
          instancePath: instancePath + "/settingsSnapshotRef",
          schemaPath: "urn:factory:common:Id:1/type",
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
    if (data.compatibilityEvidenceRef !== undefined) {
      let data7 = data.compatibilityEvidenceRef;
      if (typeof data7 === "string") {
        if (!pattern4.test(data7)) {
          const err24 = {
            instancePath: instancePath + "/compatibilityEvidenceRef",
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
          instancePath: instancePath + "/compatibilityEvidenceRef",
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
  validate86.errors = vErrors;
  return errors === 0;
}
validate86.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
function validate85(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:session:RunStart:1" */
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
    if (data.traversalId === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "traversalId" },
        message: "must have required property '" + "traversalId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.assignmentId === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "assignmentId" },
        message: "must have required property '" + "assignmentId" + "'",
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
    if (data.roleMode === undefined) {
      const err5 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "roleMode" },
        message: "must have required property '" + "roleMode" + "'",
      };
      if (vErrors === null) {
        vErrors = [err5];
      } else {
        vErrors.push(err5);
      }
      errors++;
    }
    if (data.purpose === undefined) {
      const err6 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "purpose" },
        message: "must have required property '" + "purpose" + "'",
      };
      if (vErrors === null) {
        vErrors = [err6];
      } else {
        vErrors.push(err6);
      }
      errors++;
    }
    if (data.stageRuntime === undefined) {
      const err7 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "stageRuntime" },
        message: "must have required property '" + "stageRuntime" + "'",
      };
      if (vErrors === null) {
        vErrors = [err7];
      } else {
        vErrors.push(err7);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!func1.call(schema230.properties, key0)) {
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
    if (data.projectId !== undefined) {
      let data0 = data.projectId;
      if (typeof data0 === "string") {
        if (!pattern4.test(data0)) {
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
      let data1 = data.itemId;
      if (typeof data1 === "string") {
        if (!pattern4.test(data1)) {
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
      let data2 = data.traversalId;
      if (typeof data2 === "string") {
        if (!pattern4.test(data2)) {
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
    if (data.assignmentId !== undefined) {
      let data3 = data.assignmentId;
      if (typeof data3 === "string") {
        if (!pattern4.test(data3)) {
          const err15 = {
            instancePath: instancePath + "/assignmentId",
            schemaPath: "urn:factory:common:AssignmentId:1/pattern",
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
          instancePath: instancePath + "/assignmentId",
          schemaPath: "urn:factory:common:AssignmentId:1/type",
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
    if (data.runId !== undefined) {
      let data4 = data.runId;
      if (typeof data4 === "string") {
        if (!pattern4.test(data4)) {
          const err17 = {
            instancePath: instancePath + "/runId",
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
          instancePath: instancePath + "/runId",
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
    if (data.role !== undefined) {
      let data5 = data.role;
      if (typeof data5 === "string") {
        if (!pattern9.test(data5)) {
          const err19 = {
            instancePath: instancePath + "/role",
            schemaPath: "#/properties/role/pattern",
            keyword: "pattern",
            params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
            message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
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
          instancePath: instancePath + "/role",
          schemaPath: "#/properties/role/type",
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
    if (data.provider !== undefined) {
      let data6 = data.provider;
      if (typeof data6 === "string") {
        if (!pattern9.test(data6)) {
          const err21 = {
            instancePath: instancePath + "/provider",
            schemaPath: "#/properties/provider/pattern",
            keyword: "pattern",
            params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
            message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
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
          instancePath: instancePath + "/provider",
          schemaPath: "#/properties/provider/type",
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
    if (data.profileId !== undefined) {
      let data7 = data.profileId;
      if (typeof data7 === "string") {
        if (!pattern4.test(data7)) {
          const err23 = {
            instancePath: instancePath + "/profileId",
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
          instancePath: instancePath + "/profileId",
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
    if (data.roleMode !== undefined) {
      let data8 = data.roleMode;
      if (typeof data8 !== "string") {
        const err25 = {
          instancePath: instancePath + "/roleMode",
          schemaPath: "#/properties/roleMode/type",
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
      if (!(data8 === "default" || data8 === "code" || data8 === "web")) {
        const err26 = {
          instancePath: instancePath + "/roleMode",
          schemaPath: "#/properties/roleMode/enum",
          keyword: "enum",
          params: { allowedValues: schema230.properties.roleMode.enum },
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
    if (data.purpose !== undefined) {
      let data9 = data.purpose;
      if (typeof data9 !== "string") {
        const err27 = {
          instancePath: instancePath + "/purpose",
          schemaPath: "#/properties/purpose/type",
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
      if (!(data9 === "standard" || data9 === "released_question" || data9 === "check_in_validator")) {
        const err28 = {
          instancePath: instancePath + "/purpose",
          schemaPath: "#/properties/purpose/enum",
          keyword: "enum",
          params: { allowedValues: schema230.properties.purpose.enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err28];
        } else {
          vErrors.push(err28);
        }
        errors++;
      }
    }
    if (data.stageRuntime !== undefined) {
      if (
        !validate86(data.stageRuntime, {
          instancePath: instancePath + "/stageRuntime",
          parentData: data,
          parentDataProperty: "stageRuntime",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate86.errors : vErrors.concat(validate86.errors);
        errors = vErrors.length;
      }
    }
    if (data.predecessor !== undefined) {
      let data11 = data.predecessor;
      if (data11 && typeof data11 == "object" && !Array.isArray(data11)) {
        if (data11.runId === undefined) {
          const err29 = {
            instancePath: instancePath + "/predecessor",
            schemaPath: "#/properties/predecessor/required",
            keyword: "required",
            params: { missingProperty: "runId" },
            message: "must have required property '" + "runId" + "'",
          };
          if (vErrors === null) {
            vErrors = [err29];
          } else {
            vErrors.push(err29);
          }
          errors++;
        }
        if (data11.reason === undefined) {
          const err30 = {
            instancePath: instancePath + "/predecessor",
            schemaPath: "#/properties/predecessor/required",
            keyword: "required",
            params: { missingProperty: "reason" },
            message: "must have required property '" + "reason" + "'",
          };
          if (vErrors === null) {
            vErrors = [err30];
          } else {
            vErrors.push(err30);
          }
          errors++;
        }
        for (const key1 in data11) {
          if (!(key1 === "runId" || key1 === "reason")) {
            const err31 = {
              instancePath: instancePath + "/predecessor",
              schemaPath: "#/properties/predecessor/additionalProperties",
              keyword: "additionalProperties",
              params: { additionalProperty: key1 },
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
        if (data11.runId !== undefined) {
          let data12 = data11.runId;
          if (typeof data12 === "string") {
            if (!pattern4.test(data12)) {
              const err32 = {
                instancePath: instancePath + "/predecessor/runId",
                schemaPath: "urn:factory:common:RunId:1/pattern",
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
              instancePath: instancePath + "/predecessor/runId",
              schemaPath: "urn:factory:common:RunId:1/type",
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
        if (data11.reason !== undefined) {
          let data13 = data11.reason;
          if (typeof data13 !== "string") {
            const err34 = {
              instancePath: instancePath + "/predecessor/reason",
              schemaPath: "#/properties/predecessor/properties/reason/type",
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
          if (!(data13 === "redirect" || data13 === "failover" || data13 === "revoke" || data13 === "resume")) {
            const err35 = {
              instancePath: instancePath + "/predecessor/reason",
              schemaPath: "#/properties/predecessor/properties/reason/enum",
              keyword: "enum",
              params: { allowedValues: schema230.properties.predecessor.properties.reason.enum },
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
      } else {
        const err36 = {
          instancePath: instancePath + "/predecessor",
          schemaPath: "#/properties/predecessor/type",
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
    }
  } else {
    const err37 = {
      instancePath,
      schemaPath: "#/type",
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
  validate85.errors = vErrors;
  return errors === 0;
}
validate85.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateRunTransitionReceipt = validate88;
const schema246 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:session:RunTransitionReceipt:1",
  title: "RunTransitionReceipt",
  $comment: "lifecycle: draft.",
  description: "The committed run revision and timestamp of the recorded transition.",
  type: "object",
  additionalProperties: false,
  required: ["runId", "revision", "recordedAt"],
  properties: {
    runId: { $ref: "urn:factory:common:RunId:1" },
    revision: { type: "integer", minimum: 0, maximum: 9007199254740991 },
    recordedAt: { $ref: "urn:factory:common:Instant:1" },
  },
};
function validate88(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:session:RunTransitionReceipt:1" */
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
      if (!(key0 === "runId" || key0 === "revision" || key0 === "recordedAt")) {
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
    if (data.runId !== undefined) {
      let data0 = data.runId;
      if (typeof data0 === "string") {
        if (!pattern4.test(data0)) {
          const err4 = {
            instancePath: instancePath + "/runId",
            schemaPath: "urn:factory:common:RunId:1/pattern",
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
          instancePath: instancePath + "/runId",
          schemaPath: "urn:factory:common:RunId:1/type",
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
        if (!pattern51.test(data2)) {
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
  validate88.errors = vErrors;
  return errors === 0;
}
validate88.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateRunTransitionRequest = validate89;
const schema249 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:session:RunTransitionRequest:1",
  title: "RunTransitionRequest",
  $comment: "lifecycle: draft.",
  description:
    "Records a run transition fact outside the checkpoint activities. Retries use (projectId, workflowId, effectSeq) to return the stored receipt. workflowId is run/<runId> for this run, without the project prefix Temporal uses in a shared namespace. Supply exactly one of causation, commandKey or causeRef. Control resolves and verifies the source in this project and run before recording the fact. A reference cannot authorize a transition.",
  type: "object",
  additionalProperties: false,
  required: ["projectId", "runId", "workflowId", "effectSeq", "fromState", "toState"],
  properties: {
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    runId: { $ref: "urn:factory:common:RunId:1" },
    workflowId: { type: "string", pattern: "^run/[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
    effectSeq: { type: "integer", minimum: 0, maximum: 9007199254740991 },
    fromState: { type: "string", minLength: 1, maxLength: 64 },
    toState: { type: "string", minLength: 1, maxLength: 64 },
    causation: { $ref: "urn:factory:common:Causation:1" },
    commandKey: { type: "string", format: "uuid" },
    causeRef: { $ref: "urn:factory:common:Id:1" },
  },
};
const pattern207 = new RegExp("^run/[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$", "u");
const schema252 = {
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
const schema253 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:CommandId:1",
  title: "CommandId",
  description: "A command's identity (kernel CommandId).",
  type: "string",
  pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$",
  "x-factory-brand": "CommandId",
};
function validate90(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:common:Causation:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate90.evaluated;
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
  validate90.errors = vErrors;
  evaluated0.props = props0;
  return errors === 0;
}
validate90.evaluated = { dynamicProps: true, dynamicItems: false };
function validate89(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:session:RunTransitionRequest:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate89.evaluated;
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
    if (data.workflowId === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "workflowId" },
        message: "must have required property '" + "workflowId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.effectSeq === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "effectSeq" },
        message: "must have required property '" + "effectSeq" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.fromState === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "fromState" },
        message: "must have required property '" + "fromState" + "'",
      };
      if (vErrors === null) {
        vErrors = [err4];
      } else {
        vErrors.push(err4);
      }
      errors++;
    }
    if (data.toState === undefined) {
      const err5 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "toState" },
        message: "must have required property '" + "toState" + "'",
      };
      if (vErrors === null) {
        vErrors = [err5];
      } else {
        vErrors.push(err5);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!func1.call(schema249.properties, key0)) {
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
    if (data.workflowId !== undefined) {
      let data2 = data.workflowId;
      if (typeof data2 === "string") {
        if (!pattern207.test(data2)) {
          const err11 = {
            instancePath: instancePath + "/workflowId",
            schemaPath: "#/properties/workflowId/pattern",
            keyword: "pattern",
            params: { pattern: "^run/[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
            message: 'must match pattern "' + "^run/[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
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
          instancePath: instancePath + "/workflowId",
          schemaPath: "#/properties/workflowId/type",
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
    if (data.effectSeq !== undefined) {
      let data3 = data.effectSeq;
      if (!(typeof data3 == "number" && !(data3 % 1) && !isNaN(data3) && isFinite(data3))) {
        const err13 = {
          instancePath: instancePath + "/effectSeq",
          schemaPath: "#/properties/effectSeq/type",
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
      if (typeof data3 == "number" && isFinite(data3)) {
        if (data3 > 9007199254740991 || isNaN(data3)) {
          const err14 = {
            instancePath: instancePath + "/effectSeq",
            schemaPath: "#/properties/effectSeq/maximum",
            keyword: "maximum",
            params: { comparison: "<=", limit: 9007199254740991 },
            message: "must be <= 9007199254740991",
          };
          if (vErrors === null) {
            vErrors = [err14];
          } else {
            vErrors.push(err14);
          }
          errors++;
        }
        if (data3 < 0 || isNaN(data3)) {
          const err15 = {
            instancePath: instancePath + "/effectSeq",
            schemaPath: "#/properties/effectSeq/minimum",
            keyword: "minimum",
            params: { comparison: ">=", limit: 0 },
            message: "must be >= 0",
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
    if (data.fromState !== undefined) {
      let data4 = data.fromState;
      if (typeof data4 === "string") {
        if (func15(data4) > 64) {
          const err16 = {
            instancePath: instancePath + "/fromState",
            schemaPath: "#/properties/fromState/maxLength",
            keyword: "maxLength",
            params: { limit: 64 },
            message: "must NOT have more than 64 characters",
          };
          if (vErrors === null) {
            vErrors = [err16];
          } else {
            vErrors.push(err16);
          }
          errors++;
        }
        if (func15(data4) < 1) {
          const err17 = {
            instancePath: instancePath + "/fromState",
            schemaPath: "#/properties/fromState/minLength",
            keyword: "minLength",
            params: { limit: 1 },
            message: "must NOT have fewer than 1 characters",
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
          instancePath: instancePath + "/fromState",
          schemaPath: "#/properties/fromState/type",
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
    if (data.toState !== undefined) {
      let data5 = data.toState;
      if (typeof data5 === "string") {
        if (func15(data5) > 64) {
          const err19 = {
            instancePath: instancePath + "/toState",
            schemaPath: "#/properties/toState/maxLength",
            keyword: "maxLength",
            params: { limit: 64 },
            message: "must NOT have more than 64 characters",
          };
          if (vErrors === null) {
            vErrors = [err19];
          } else {
            vErrors.push(err19);
          }
          errors++;
        }
        if (func15(data5) < 1) {
          const err20 = {
            instancePath: instancePath + "/toState",
            schemaPath: "#/properties/toState/minLength",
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
      } else {
        const err21 = {
          instancePath: instancePath + "/toState",
          schemaPath: "#/properties/toState/type",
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
    if (data.causation !== undefined) {
      if (
        !validate90(data.causation, {
          instancePath: instancePath + "/causation",
          parentData: data,
          parentDataProperty: "causation",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate90.errors : vErrors.concat(validate90.errors);
        errors = vErrors.length;
      }
    }
    if (data.commandKey !== undefined) {
      let data7 = data.commandKey;
      if (typeof data7 === "string") {
        if (!formats14(data7)) {
          const err22 = {
            instancePath: instancePath + "/commandKey",
            schemaPath: "#/properties/commandKey/format",
            keyword: "format",
            params: { format: "uuid" },
            message: 'must match format "' + "uuid" + '"',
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
          instancePath: instancePath + "/commandKey",
          schemaPath: "#/properties/commandKey/type",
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
    if (data.causeRef !== undefined) {
      let data8 = data.causeRef;
      if (typeof data8 === "string") {
        if (!pattern4.test(data8)) {
          const err24 = {
            instancePath: instancePath + "/causeRef",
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
          instancePath: instancePath + "/causeRef",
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
  validate89.errors = vErrors;
  return errors === 0;
}
validate89.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateSessionApprovalResolved = validate92;
const schema263 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:session:SessionApprovalResolved:1",
  title: "SessionApprovalResolved",
  $comment: "lifecycle: draft.",
  description: "A final decision for the approval awaited by a run. Only a void carries a cause.",
  type: "object",
  additionalProperties: false,
  required: ["projectId", "assignmentId", "runId", "approvalId", "state"],
  properties: {
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    assignmentId: { $ref: "urn:factory:common:AssignmentId:1" },
    runId: { $ref: "urn:factory:common:RunId:1" },
    approvalId: { $ref: "urn:factory:common:Id:1" },
    state: { type: "string", enum: ["approved", "denied", "expired", "voided"] },
    voidCause: {
      type: "string",
      enum: ["digest_changed", "policy_tightened", "revoked", "item_cancelled", "target_changed"],
    },
  },
};
function validate92(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:session:SessionApprovalResolved:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate92.evaluated;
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
    if (data.runId === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "runId" },
        message: "must have required property '" + "runId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.approvalId === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "approvalId" },
        message: "must have required property '" + "approvalId" + "'",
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
          key0 === "projectId" ||
          key0 === "assignmentId" ||
          key0 === "runId" ||
          key0 === "approvalId" ||
          key0 === "state" ||
          key0 === "voidCause"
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
        if (!pattern4.test(data0)) {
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
    if (data.assignmentId !== undefined) {
      let data1 = data.assignmentId;
      if (typeof data1 === "string") {
        if (!pattern4.test(data1)) {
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
      let data2 = data.runId;
      if (typeof data2 === "string") {
        if (!pattern4.test(data2)) {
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
    if (data.approvalId !== undefined) {
      let data3 = data.approvalId;
      if (typeof data3 === "string") {
        if (!pattern4.test(data3)) {
          const err12 = {
            instancePath: instancePath + "/approvalId",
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
          instancePath: instancePath + "/approvalId",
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
    if (data.state !== undefined) {
      let data4 = data.state;
      if (typeof data4 !== "string") {
        const err14 = {
          instancePath: instancePath + "/state",
          schemaPath: "#/properties/state/type",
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
      if (!(data4 === "approved" || data4 === "denied" || data4 === "expired" || data4 === "voided")) {
        const err15 = {
          instancePath: instancePath + "/state",
          schemaPath: "#/properties/state/enum",
          keyword: "enum",
          params: { allowedValues: schema263.properties.state.enum },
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
    if (data.voidCause !== undefined) {
      let data5 = data.voidCause;
      if (typeof data5 !== "string") {
        const err16 = {
          instancePath: instancePath + "/voidCause",
          schemaPath: "#/properties/voidCause/type",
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
          data5 === "digest_changed" ||
          data5 === "policy_tightened" ||
          data5 === "revoked" ||
          data5 === "item_cancelled" ||
          data5 === "target_changed"
        )
      ) {
        const err17 = {
          instancePath: instancePath + "/voidCause",
          schemaPath: "#/properties/voidCause/enum",
          keyword: "enum",
          params: { allowedValues: schema263.properties.voidCause.enum },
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
  validate92.errors = vErrors;
  return errors === 0;
}
validate92.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateSessionProbeRequest = validate93;
const schema268 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:session:SessionProbeRequest:1",
  title: "SessionProbeRequest",
  $comment: "lifecycle: draft. The owning feature sets the final fields before it moves to published.",
  description:
    "Check the host CLI against the tool set and start settings selected for this profile. cliDigest pins the host executable. configDigest pins the host CLI start settings.",
  type: "object",
  additionalProperties: false,
  required: [
    "requestId",
    "projectId",
    "profileId",
    "provider",
    "adapterVersion",
    "cliVersion",
    "cliDigest",
    "configDigest",
    "expectedTools",
    "probeGeneration",
    "trigger",
  ],
  properties: {
    requestId: { $ref: "urn:factory:common:Id:1" },
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    profileId: { $ref: "urn:factory:common:Id:1" },
    provider: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
    adapterVersion: { $ref: "urn:factory:common:Id:1" },
    cliVersion: { $ref: "urn:factory:common:Id:1" },
    cliDigest: { $ref: "urn:factory:common:Digest:1", "x-factory-digest": "bytes" },
    configDigest: { $ref: "urn:factory:common:Digest:1", "x-factory-digest": "canonical" },
    expectedTools: {
      type: "array",
      minItems: 1,
      uniqueItems: true,
      "x-factory-set": true,
      items: { $ref: "urn:factory:common:Id:1" },
    },
    probeGeneration: { type: "integer", minimum: 1, maximum: 9007199254740991 },
    trigger: { type: "string", enum: ["probe_started", "material_change"] },
  },
};
function validate93(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:session:SessionProbeRequest:1" */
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
    if (data.profileId === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "profileId" },
        message: "must have required property '" + "profileId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.provider === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "provider" },
        message: "must have required property '" + "provider" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.adapterVersion === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "adapterVersion" },
        message: "must have required property '" + "adapterVersion" + "'",
      };
      if (vErrors === null) {
        vErrors = [err4];
      } else {
        vErrors.push(err4);
      }
      errors++;
    }
    if (data.cliVersion === undefined) {
      const err5 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "cliVersion" },
        message: "must have required property '" + "cliVersion" + "'",
      };
      if (vErrors === null) {
        vErrors = [err5];
      } else {
        vErrors.push(err5);
      }
      errors++;
    }
    if (data.cliDigest === undefined) {
      const err6 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "cliDigest" },
        message: "must have required property '" + "cliDigest" + "'",
      };
      if (vErrors === null) {
        vErrors = [err6];
      } else {
        vErrors.push(err6);
      }
      errors++;
    }
    if (data.configDigest === undefined) {
      const err7 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "configDigest" },
        message: "must have required property '" + "configDigest" + "'",
      };
      if (vErrors === null) {
        vErrors = [err7];
      } else {
        vErrors.push(err7);
      }
      errors++;
    }
    if (data.expectedTools === undefined) {
      const err8 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "expectedTools" },
        message: "must have required property '" + "expectedTools" + "'",
      };
      if (vErrors === null) {
        vErrors = [err8];
      } else {
        vErrors.push(err8);
      }
      errors++;
    }
    if (data.probeGeneration === undefined) {
      const err9 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "probeGeneration" },
        message: "must have required property '" + "probeGeneration" + "'",
      };
      if (vErrors === null) {
        vErrors = [err9];
      } else {
        vErrors.push(err9);
      }
      errors++;
    }
    if (data.trigger === undefined) {
      const err10 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "trigger" },
        message: "must have required property '" + "trigger" + "'",
      };
      if (vErrors === null) {
        vErrors = [err10];
      } else {
        vErrors.push(err10);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!func1.call(schema268.properties, key0)) {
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
    if (data.requestId !== undefined) {
      let data0 = data.requestId;
      if (typeof data0 === "string") {
        if (!pattern4.test(data0)) {
          const err12 = {
            instancePath: instancePath + "/requestId",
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
          instancePath: instancePath + "/requestId",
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
    if (data.profileId !== undefined) {
      let data2 = data.profileId;
      if (typeof data2 === "string") {
        if (!pattern4.test(data2)) {
          const err16 = {
            instancePath: instancePath + "/profileId",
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
          instancePath: instancePath + "/profileId",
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
    if (data.provider !== undefined) {
      let data3 = data.provider;
      if (typeof data3 === "string") {
        if (!pattern9.test(data3)) {
          const err18 = {
            instancePath: instancePath + "/provider",
            schemaPath: "#/properties/provider/pattern",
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
          instancePath: instancePath + "/provider",
          schemaPath: "#/properties/provider/type",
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
    if (data.adapterVersion !== undefined) {
      let data4 = data.adapterVersion;
      if (typeof data4 === "string") {
        if (!pattern4.test(data4)) {
          const err20 = {
            instancePath: instancePath + "/adapterVersion",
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
          instancePath: instancePath + "/adapterVersion",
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
    if (data.cliVersion !== undefined) {
      let data5 = data.cliVersion;
      if (typeof data5 === "string") {
        if (!pattern4.test(data5)) {
          const err22 = {
            instancePath: instancePath + "/cliVersion",
            schemaPath: "urn:factory:common:Id:1/pattern",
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
          instancePath: instancePath + "/cliVersion",
          schemaPath: "urn:factory:common:Id:1/type",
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
    if (data.cliDigest !== undefined) {
      let data6 = data.cliDigest;
      if (typeof data6 === "string") {
        if (!pattern10.test(data6)) {
          const err24 = {
            instancePath: instancePath + "/cliDigest",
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
          instancePath: instancePath + "/cliDigest",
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
    if (data.configDigest !== undefined) {
      let data7 = data.configDigest;
      if (typeof data7 === "string") {
        if (!pattern10.test(data7)) {
          const err26 = {
            instancePath: instancePath + "/configDigest",
            schemaPath: "urn:factory:common:Digest:1/pattern",
            keyword: "pattern",
            params: { pattern: "^sha256:[0-9a-f]{64}$" },
            message: 'must match pattern "' + "^sha256:[0-9a-f]{64}$" + '"',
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
          instancePath: instancePath + "/configDigest",
          schemaPath: "urn:factory:common:Digest:1/type",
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
    if (data.expectedTools !== undefined) {
      let data8 = data.expectedTools;
      if (Array.isArray(data8)) {
        if (data8.length < 1) {
          const err28 = {
            instancePath: instancePath + "/expectedTools",
            schemaPath: "#/properties/expectedTools/minItems",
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
        const len0 = data8.length;
        for (let i0 = 0; i0 < len0; i0++) {
          let data9 = data8[i0];
          if (typeof data9 === "string") {
            if (!pattern4.test(data9)) {
              const err29 = {
                instancePath: instancePath + "/expectedTools/" + i0,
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
              instancePath: instancePath + "/expectedTools/" + i0,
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
        let i1 = data8.length;
        let j0;
        if (i1 > 1) {
          outer0: for (; i1--; ) {
            for (j0 = i1; j0--; ) {
              if (func0(data8[i1], data8[j0])) {
                const err31 = {
                  instancePath: instancePath + "/expectedTools",
                  schemaPath: "#/properties/expectedTools/uniqueItems",
                  keyword: "uniqueItems",
                  params: { i: i1, j: j0 },
                  message: "must NOT have duplicate items (items ## " + j0 + " and " + i1 + " are identical)",
                };
                if (vErrors === null) {
                  vErrors = [err31];
                } else {
                  vErrors.push(err31);
                }
                errors++;
                break outer0;
              }
            }
          }
        }
      } else {
        const err32 = {
          instancePath: instancePath + "/expectedTools",
          schemaPath: "#/properties/expectedTools/type",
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
    if (data.probeGeneration !== undefined) {
      let data10 = data.probeGeneration;
      if (!(typeof data10 == "number" && !(data10 % 1) && !isNaN(data10) && isFinite(data10))) {
        const err33 = {
          instancePath: instancePath + "/probeGeneration",
          schemaPath: "#/properties/probeGeneration/type",
          keyword: "type",
          params: { type: "integer" },
          message: "must be integer",
        };
        if (vErrors === null) {
          vErrors = [err33];
        } else {
          vErrors.push(err33);
        }
        errors++;
      }
      if (typeof data10 == "number" && isFinite(data10)) {
        if (data10 > 9007199254740991 || isNaN(data10)) {
          const err34 = {
            instancePath: instancePath + "/probeGeneration",
            schemaPath: "#/properties/probeGeneration/maximum",
            keyword: "maximum",
            params: { comparison: "<=", limit: 9007199254740991 },
            message: "must be <= 9007199254740991",
          };
          if (vErrors === null) {
            vErrors = [err34];
          } else {
            vErrors.push(err34);
          }
          errors++;
        }
        if (data10 < 1 || isNaN(data10)) {
          const err35 = {
            instancePath: instancePath + "/probeGeneration",
            schemaPath: "#/properties/probeGeneration/minimum",
            keyword: "minimum",
            params: { comparison: ">=", limit: 1 },
            message: "must be >= 1",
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
    if (data.trigger !== undefined) {
      let data11 = data.trigger;
      if (typeof data11 !== "string") {
        const err36 = {
          instancePath: instancePath + "/trigger",
          schemaPath: "#/properties/trigger/type",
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
      if (!(data11 === "probe_started" || data11 === "material_change")) {
        const err37 = {
          instancePath: instancePath + "/trigger",
          schemaPath: "#/properties/trigger/enum",
          keyword: "enum",
          params: { allowedValues: schema268.properties.trigger.enum },
          message: "must be equal to one of the allowed values",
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
  validate93.errors = vErrors;
  return errors === 0;
}
validate93.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateSessionProbeResult = validate94;
const schema277 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:session:SessionProbeResult:1",
  title: "SessionProbeResult",
  $comment: "lifecycle: draft. The owning feature sets the final fields before it moves to published.",
  description: "Isolation requires a successful control, a matching tool set and every host access route blocked.",
  type: "object",
  additionalProperties: false,
  required: ["requestId", "projectId", "profileId", "probeGeneration", "outcome"],
  properties: {
    requestId: { $ref: "urn:factory:common:Id:1" },
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    profileId: { $ref: "urn:factory:common:Id:1" },
    probeGeneration: { type: "integer", minimum: 1, maximum: 9007199254740991 },
    outcome: { type: "string", enum: ["isolated", "failed", "timeout", "inconclusive"] },
    evidence: { $ref: "urn:factory:session:CredentialIsolationEvidence:1" },
  },
};
function validate94(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:session:SessionProbeResult:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate94.evaluated;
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
    if (data.profileId === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "profileId" },
        message: "must have required property '" + "profileId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.probeGeneration === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "probeGeneration" },
        message: "must have required property '" + "probeGeneration" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.outcome === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "outcome" },
        message: "must have required property '" + "outcome" + "'",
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
          key0 === "requestId" ||
          key0 === "projectId" ||
          key0 === "profileId" ||
          key0 === "probeGeneration" ||
          key0 === "outcome" ||
          key0 === "evidence"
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
    if (data.requestId !== undefined) {
      let data0 = data.requestId;
      if (typeof data0 === "string") {
        if (!pattern4.test(data0)) {
          const err6 = {
            instancePath: instancePath + "/requestId",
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
          instancePath: instancePath + "/requestId",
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
    if (data.projectId !== undefined) {
      let data1 = data.projectId;
      if (typeof data1 === "string") {
        if (!pattern4.test(data1)) {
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
    if (data.profileId !== undefined) {
      let data2 = data.profileId;
      if (typeof data2 === "string") {
        if (!pattern4.test(data2)) {
          const err10 = {
            instancePath: instancePath + "/profileId",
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
          instancePath: instancePath + "/profileId",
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
    if (data.probeGeneration !== undefined) {
      let data3 = data.probeGeneration;
      if (!(typeof data3 == "number" && !(data3 % 1) && !isNaN(data3) && isFinite(data3))) {
        const err12 = {
          instancePath: instancePath + "/probeGeneration",
          schemaPath: "#/properties/probeGeneration/type",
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
            instancePath: instancePath + "/probeGeneration",
            schemaPath: "#/properties/probeGeneration/maximum",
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
            instancePath: instancePath + "/probeGeneration",
            schemaPath: "#/properties/probeGeneration/minimum",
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
    if (data.outcome !== undefined) {
      let data4 = data.outcome;
      if (typeof data4 !== "string") {
        const err15 = {
          instancePath: instancePath + "/outcome",
          schemaPath: "#/properties/outcome/type",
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
      if (!(data4 === "isolated" || data4 === "failed" || data4 === "timeout" || data4 === "inconclusive")) {
        const err16 = {
          instancePath: instancePath + "/outcome",
          schemaPath: "#/properties/outcome/enum",
          keyword: "enum",
          params: { allowedValues: schema277.properties.outcome.enum },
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
    if (data.evidence !== undefined) {
      if (
        !validate37(data.evidence, {
          instancePath: instancePath + "/evidence",
          parentData: data,
          parentDataProperty: "evidence",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate37.errors : vErrors.concat(validate37.errors);
        errors = vErrors.length;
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
  validate94.errors = vErrors;
  return errors === 0;
}
validate94.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateSpawnResolvedSignal = validate96;
const schema281 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:session:SpawnResolvedSignal:1",
  title: "SpawnResolvedSignal",
  $comment: "lifecycle: draft. The owning feature sets the final fields before it moves to published.",
  description: "The item's recorded result for the ask and ladder step. A refused spawn carries no assignment.",
  type: "object",
  additionalProperties: false,
  required: ["projectId", "askId", "ladderStep", "decisionRef"],
  properties: {
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    askId: { $ref: "urn:factory:common:Id:1" },
    ladderStep: { type: "integer", enum: [0, 1, 2, 3] },
    decisionRef: { $ref: "urn:factory:common:Id:1" },
    assignmentId: { $ref: "urn:factory:common:AssignmentId:1" },
  },
};
function validate96(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:session:SpawnResolvedSignal:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate96.evaluated;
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
    if (data.askId === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "askId" },
        message: "must have required property '" + "askId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.ladderStep === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "ladderStep" },
        message: "must have required property '" + "ladderStep" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.decisionRef === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "decisionRef" },
        message: "must have required property '" + "decisionRef" + "'",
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
          key0 === "projectId" ||
          key0 === "askId" ||
          key0 === "ladderStep" ||
          key0 === "decisionRef" ||
          key0 === "assignmentId"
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
    if (data.projectId !== undefined) {
      let data0 = data.projectId;
      if (typeof data0 === "string") {
        if (!pattern4.test(data0)) {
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
    if (data.askId !== undefined) {
      let data1 = data.askId;
      if (typeof data1 === "string") {
        if (!pattern4.test(data1)) {
          const err7 = {
            instancePath: instancePath + "/askId",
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
          instancePath: instancePath + "/askId",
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
    if (data.ladderStep !== undefined) {
      let data2 = data.ladderStep;
      if (!(typeof data2 == "number" && !(data2 % 1) && !isNaN(data2) && isFinite(data2))) {
        const err9 = {
          instancePath: instancePath + "/ladderStep",
          schemaPath: "#/properties/ladderStep/type",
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
      if (!(data2 === 0 || data2 === 1 || data2 === 2 || data2 === 3)) {
        const err10 = {
          instancePath: instancePath + "/ladderStep",
          schemaPath: "#/properties/ladderStep/enum",
          keyword: "enum",
          params: { allowedValues: schema281.properties.ladderStep.enum },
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
    if (data.decisionRef !== undefined) {
      let data3 = data.decisionRef;
      if (typeof data3 === "string") {
        if (!pattern4.test(data3)) {
          const err11 = {
            instancePath: instancePath + "/decisionRef",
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
          instancePath: instancePath + "/decisionRef",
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
    if (data.assignmentId !== undefined) {
      let data4 = data.assignmentId;
      if (typeof data4 === "string") {
        if (!pattern4.test(data4)) {
          const err13 = {
            instancePath: instancePath + "/assignmentId",
            schemaPath: "urn:factory:common:AssignmentId:1/pattern",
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
          instancePath: instancePath + "/assignmentId",
          schemaPath: "urn:factory:common:AssignmentId:1/type",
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
  validate96.errors = vErrors;
  return errors === 0;
}
validate96.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateSuccessorStartedSignal = validate97;
const schema286 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:session:SuccessorStartedSignal:1",
  title: "SuccessorStartedSignal",
  $comment: "lifecycle: draft.",
  description:
    "The owning WorkItemWorkflow confirms it started successorRunId for this assignment. The receiving RunWorkflow is the old run named by runId, which must differ from successorRunId. RunWorkflow records the successor ID in any non-final state. It keeps the ID in its own state and applies successor_started only when the run is idle or stopped and cleanup is complete. Until then it admits no new turn and releases no resources. It returns the recorded ID in its superseded outcome. Confirmation of the same old and new run pair is a repeat with no further effect. A conflicting repeat cannot change the confirmed successor. Ignore a late confirmation after the old run has reached a final state. Ignore foreign confirmations from a workflow other than the owning WorkItemWorkflow or for another project, assignment or old run.",
  type: "object",
  additionalProperties: false,
  required: ["projectId", "assignmentId", "runId", "successorRunId"],
  properties: {
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    assignmentId: { $ref: "urn:factory:common:AssignmentId:1" },
    runId: { $ref: "urn:factory:common:RunId:1" },
    successorRunId: { $ref: "urn:factory:common:RunId:1" },
  },
};
function validate97(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:session:SuccessorStartedSignal:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate97.evaluated;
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
    if (data.runId === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "runId" },
        message: "must have required property '" + "runId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.successorRunId === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "successorRunId" },
        message: "must have required property '" + "successorRunId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "projectId" || key0 === "assignmentId" || key0 === "runId" || key0 === "successorRunId")) {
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
        if (!pattern4.test(data0)) {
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
    if (data.assignmentId !== undefined) {
      let data1 = data.assignmentId;
      if (typeof data1 === "string") {
        if (!pattern4.test(data1)) {
          const err7 = {
            instancePath: instancePath + "/assignmentId",
            schemaPath: "urn:factory:common:AssignmentId:1/pattern",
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
          instancePath: instancePath + "/assignmentId",
          schemaPath: "urn:factory:common:AssignmentId:1/type",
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
      let data2 = data.runId;
      if (typeof data2 === "string") {
        if (!pattern4.test(data2)) {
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
    if (data.successorRunId !== undefined) {
      let data3 = data.successorRunId;
      if (typeof data3 === "string") {
        if (!pattern4.test(data3)) {
          const err11 = {
            instancePath: instancePath + "/successorRunId",
            schemaPath: "urn:factory:common:RunId:1/pattern",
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
          instancePath: instancePath + "/successorRunId",
          schemaPath: "urn:factory:common:RunId:1/type",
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
  validate97.errors = vErrors;
  return errors === 0;
}
validate97.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateTeardownRequest = validate98;
const schema291 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:session:TeardownRequest:1",
  title: "TeardownRequest",
  $comment: "lifecycle: draft.",
  description:
    "Run under workflow control on the original provisioning host, even without an active slot or attempt. Verify the provisioning fence and remove only its sandbox for this project, run, assignment and session. Teardown is safe to repeat after a stop or a newer fence and preserves the journal and workspace.",
  type: "object",
  additionalProperties: false,
  required: ["projectId", "runId", "assignmentId", "fence", "sessionId"],
  properties: {
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    runId: { $ref: "urn:factory:common:RunId:1" },
    assignmentId: { $ref: "urn:factory:common:AssignmentId:1" },
    fence: { $ref: "urn:factory:common:Fence:1" },
    sessionId: { $ref: "urn:factory:common:Id:1" },
  },
};
function validate98(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:session:TeardownRequest:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate98.evaluated;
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
    if (data.assignmentId === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "assignmentId" },
        message: "must have required property '" + "assignmentId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.fence === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "fence" },
        message: "must have required property '" + "fence" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.sessionId === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "sessionId" },
        message: "must have required property '" + "sessionId" + "'",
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
          key0 === "runId" ||
          key0 === "assignmentId" ||
          key0 === "fence" ||
          key0 === "sessionId"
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
        if (!pattern4.test(data0)) {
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
    if (data.runId !== undefined) {
      let data1 = data.runId;
      if (typeof data1 === "string") {
        if (!pattern4.test(data1)) {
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
    if (data.assignmentId !== undefined) {
      let data2 = data.assignmentId;
      if (typeof data2 === "string") {
        if (!pattern4.test(data2)) {
          const err10 = {
            instancePath: instancePath + "/assignmentId",
            schemaPath: "urn:factory:common:AssignmentId:1/pattern",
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
          instancePath: instancePath + "/assignmentId",
          schemaPath: "urn:factory:common:AssignmentId:1/type",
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
    if (data.fence !== undefined) {
      if (
        !validate23(data.fence, {
          instancePath: instancePath + "/fence",
          parentData: data,
          parentDataProperty: "fence",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate23.errors : vErrors.concat(validate23.errors);
        errors = vErrors.length;
      }
    }
    if (data.sessionId !== undefined) {
      let data4 = data.sessionId;
      if (typeof data4 === "string") {
        if (!pattern4.test(data4)) {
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
  validate98.errors = vErrors;
  return errors === 0;
}
validate98.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateTeardownResult = validate100;
const schema296 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:session:TeardownResult:1",
  title: "TeardownResult",
  $comment: "lifecycle: draft.",
  description: "Whether the session sandbox was removed or was already absent.",
  type: "object",
  additionalProperties: false,
  required: ["sessionId", "disposition"],
  properties: {
    sessionId: { $ref: "urn:factory:common:Id:1" },
    disposition: { type: "string", enum: ["removed", "absent"] },
  },
};
function validate100(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:session:TeardownResult:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate100.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (data && typeof data == "object" && !Array.isArray(data)) {
    if (data.sessionId === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "sessionId" },
        message: "must have required property '" + "sessionId" + "'",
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
    for (const key0 in data) {
      if (!(key0 === "sessionId" || key0 === "disposition")) {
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
    if (data.sessionId !== undefined) {
      let data0 = data.sessionId;
      if (typeof data0 === "string") {
        if (!pattern4.test(data0)) {
          const err3 = {
            instancePath: instancePath + "/sessionId",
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
          instancePath: instancePath + "/sessionId",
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
    if (data.disposition !== undefined) {
      let data1 = data.disposition;
      if (typeof data1 !== "string") {
        const err5 = {
          instancePath: instancePath + "/disposition",
          schemaPath: "#/properties/disposition/type",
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
      if (!(data1 === "removed" || data1 === "absent")) {
        const err6 = {
          instancePath: instancePath + "/disposition",
          schemaPath: "#/properties/disposition/enum",
          keyword: "enum",
          params: { allowedValues: schema296.properties.disposition.enum },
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
  validate100.errors = vErrors;
  return errors === 0;
}
validate100.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateTurnAbandonDisposition = validate101;
const schema298 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:session:TurnAbandonDisposition:1",
  title: "TurnAbandonDisposition",
  $comment:
    "lifecycle: draft. The design names this shape without fields; the owning feature sets the final fields before it moves to published.",
  description:
    "The result of session.abandonTurn.v1. A replay returns the same disposition. If the turn was already committed, checkpointId names its stored checkpoint so session.readTurn.v1 can read it with logicalTurn.",
  type: "object",
  discriminator: { propertyName: "variant" },
  oneOf: [
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "logicalTurn", "event"],
      properties: {
        variant: { const: "abandoned" },
        logicalTurn: { $ref: "urn:factory:common:LogicalTurn:1" },
        event: { $ref: "urn:factory:session:TurnAbandonEvent:1" },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "logicalTurn", "checkpointId"],
      properties: {
        variant: { const: "already_committed" },
        logicalTurn: { $ref: "urn:factory:common:LogicalTurn:1" },
        checkpointId: { $ref: "urn:factory:common:Id:1" },
      },
    },
  ],
};
const schema299 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:session:TurnAbandonEvent:1",
  title: "TurnAbandonEvent",
  $comment:
    "lifecycle: draft. The design names this shape without fields; the owning feature sets the final fields before it moves to published.",
  description: "What ends a reserved turn without a commit.",
  type: "string",
  enum: ["nothing_presented", "fresh_rehydration", "failover_fresh_session", "stop_or_cancel"],
};
function validate101(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:session:TurnAbandonDisposition:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate101.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (data && typeof data == "object" && !Array.isArray(data)) {
    const tag0 = data.variant;
    if (typeof tag0 == "string") {
      if (tag0 === "abandoned") {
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
          if (data.logicalTurn === undefined) {
            const err1 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "logicalTurn" },
              message: "must have required property '" + "logicalTurn" + "'",
            };
            if (vErrors === null) {
              vErrors = [err1];
            } else {
              vErrors.push(err1);
            }
            errors++;
          }
          if (data.event === undefined) {
            const err2 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "event" },
              message: "must have required property '" + "event" + "'",
            };
            if (vErrors === null) {
              vErrors = [err2];
            } else {
              vErrors.push(err2);
            }
            errors++;
          }
          for (const key0 in data) {
            if (!(key0 === "variant" || key0 === "logicalTurn" || key0 === "event")) {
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
            if ("abandoned" !== data.variant) {
              const err4 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/0/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "abandoned" },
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
          if (data.logicalTurn !== undefined) {
            if (
              !validate30(data.logicalTurn, {
                instancePath: instancePath + "/logicalTurn",
                parentData: data,
                parentDataProperty: "logicalTurn",
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate30.errors : vErrors.concat(validate30.errors);
              errors = vErrors.length;
            }
          }
          if (data.event !== undefined) {
            let data2 = data.event;
            if (typeof data2 !== "string") {
              const err5 = {
                instancePath: instancePath + "/event",
                schemaPath: "urn:factory:session:TurnAbandonEvent:1/type",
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
                data2 === "nothing_presented" ||
                data2 === "fresh_rehydration" ||
                data2 === "failover_fresh_session" ||
                data2 === "stop_or_cancel"
              )
            ) {
              const err6 = {
                instancePath: instancePath + "/event",
                schemaPath: "urn:factory:session:TurnAbandonEvent:1/enum",
                keyword: "enum",
                params: { allowedValues: schema299.enum },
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
            schemaPath: "#/oneOf/0/type",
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
        var props0 = true;
      } else if (tag0 === "already_committed") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.variant === undefined) {
            const err8 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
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
          if (data.logicalTurn === undefined) {
            const err9 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "logicalTurn" },
              message: "must have required property '" + "logicalTurn" + "'",
            };
            if (vErrors === null) {
              vErrors = [err9];
            } else {
              vErrors.push(err9);
            }
            errors++;
          }
          if (data.checkpointId === undefined) {
            const err10 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "checkpointId" },
              message: "must have required property '" + "checkpointId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err10];
            } else {
              vErrors.push(err10);
            }
            errors++;
          }
          for (const key1 in data) {
            if (!(key1 === "variant" || key1 === "logicalTurn" || key1 === "checkpointId")) {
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
            if ("already_committed" !== data.variant) {
              const err12 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/1/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "already_committed" },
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
          if (data.logicalTurn !== undefined) {
            if (
              !validate30(data.logicalTurn, {
                instancePath: instancePath + "/logicalTurn",
                parentData: data,
                parentDataProperty: "logicalTurn",
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate30.errors : vErrors.concat(validate30.errors);
              errors = vErrors.length;
            }
          }
          if (data.checkpointId !== undefined) {
            let data5 = data.checkpointId;
            if (typeof data5 === "string") {
              if (!pattern4.test(data5)) {
                const err13 = {
                  instancePath: instancePath + "/checkpointId",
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
                instancePath: instancePath + "/checkpointId",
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
        } else {
          const err15 = {
            instancePath,
            schemaPath: "#/oneOf/1/type",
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
      } else {
        const err16 = {
          instancePath,
          schemaPath: "#/discriminator",
          keyword: "discriminator",
          params: { error: "mapping", tag: "variant", tagValue: tag0 },
          message: 'value of tag "variant" must be in oneOf',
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
        instancePath,
        schemaPath: "#/discriminator",
        keyword: "discriminator",
        params: { error: "tag", tag: "variant", tagValue: tag0 },
        message: 'tag "variant" must be string',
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
  validate101.errors = vErrors;
  evaluated0.props = props0;
  return errors === 0;
}
validate101.evaluated = { dynamicProps: true, dynamicItems: false };
export const validateTurnAbandonEvent = validate104;
function validate104(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:session:TurnAbandonEvent:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate104.evaluated;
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
      data === "nothing_presented" ||
      data === "fresh_rehydration" ||
      data === "failover_fresh_session" ||
      data === "stop_or_cancel"
    )
  ) {
    const err1 = {
      instancePath,
      schemaPath: "#/enum",
      keyword: "enum",
      params: { allowedValues: schema299.enum },
      message: "must be equal to one of the allowed values",
    };
    if (vErrors === null) {
      vErrors = [err1];
    } else {
      vErrors.push(err1);
    }
    errors++;
  }
  validate104.errors = vErrors;
  return errors === 0;
}
validate104.evaluated = { dynamicProps: false, dynamicItems: false };
export const validateTurnAbandonRequest = validate105;
const schema302 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:session:TurnAbandonRequest:1",
  title: "TurnAbandonRequest",
  $comment: "lifecycle: draft.",
  description:
    "The owning workflow names the reservation fence even after a stop or replacement. Control locks the current fence and reservation, checks ownership and the intervening cleanup reason, and replays a stored disposition. A committed turn stays committed.",
  type: "object",
  additionalProperties: false,
  required: ["logicalTurn", "fence", "event"],
  properties: {
    logicalTurn: { $ref: "urn:factory:common:LogicalTurn:1" },
    fence: { $ref: "urn:factory:common:Fence:1" },
    event: { $ref: "urn:factory:session:TurnAbandonEvent:1" },
  },
};
function validate105(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:session:TurnAbandonRequest:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate105.evaluated;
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
    if (data.fence === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "fence" },
        message: "must have required property '" + "fence" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.event === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "event" },
        message: "must have required property '" + "event" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "logicalTurn" || key0 === "fence" || key0 === "event")) {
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
    if (data.logicalTurn !== undefined) {
      if (
        !validate30(data.logicalTurn, {
          instancePath: instancePath + "/logicalTurn",
          parentData: data,
          parentDataProperty: "logicalTurn",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate30.errors : vErrors.concat(validate30.errors);
        errors = vErrors.length;
      }
    }
    if (data.fence !== undefined) {
      if (
        !validate23(data.fence, {
          instancePath: instancePath + "/fence",
          parentData: data,
          parentDataProperty: "fence",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate23.errors : vErrors.concat(validate23.errors);
        errors = vErrors.length;
      }
    }
    if (data.event !== undefined) {
      let data2 = data.event;
      if (typeof data2 !== "string") {
        const err4 = {
          instancePath: instancePath + "/event",
          schemaPath: "urn:factory:session:TurnAbandonEvent:1/type",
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
      if (
        !(
          data2 === "nothing_presented" ||
          data2 === "fresh_rehydration" ||
          data2 === "failover_fresh_session" ||
          data2 === "stop_or_cancel"
        )
      ) {
        const err5 = {
          instancePath: instancePath + "/event",
          schemaPath: "urn:factory:session:TurnAbandonEvent:1/enum",
          keyword: "enum",
          params: { allowedValues: schema299.enum },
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
  validate105.errors = vErrors;
  return errors === 0;
}
validate105.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateTurnContent = validate108;
const schema304 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:session:TurnContent:1",
  title: "TurnContent",
  $comment: "lifecycle: draft.",
  description:
    "Text approved for presentation, pinned by TurnExecution.turnContentDigest. Messages correspond to deliveryIds in order. An objective-only turn has an empty list.",
  type: "object",
  additionalProperties: false,
  required: ["objective", "messages"],
  properties: {
    objective: { type: "string", minLength: 1 },
    messages: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["deliveryId", "body", "labels"],
        properties: {
          deliveryId: { $ref: "urn:factory:common:Id:1" },
          body: { type: "string", minLength: 1 },
          labels: { $ref: "urn:factory:common:Labels:1" },
        },
      },
    },
  },
};
function validate108(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:session:TurnContent:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate108.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (data && typeof data == "object" && !Array.isArray(data)) {
    if (data.objective === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "objective" },
        message: "must have required property '" + "objective" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.messages === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "messages" },
        message: "must have required property '" + "messages" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "objective" || key0 === "messages")) {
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
    if (data.objective !== undefined) {
      let data0 = data.objective;
      if (typeof data0 === "string") {
        if (func15(data0) < 1) {
          const err3 = {
            instancePath: instancePath + "/objective",
            schemaPath: "#/properties/objective/minLength",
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
          instancePath: instancePath + "/objective",
          schemaPath: "#/properties/objective/type",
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
    if (data.messages !== undefined) {
      let data1 = data.messages;
      if (Array.isArray(data1)) {
        const len0 = data1.length;
        for (let i0 = 0; i0 < len0; i0++) {
          let data2 = data1[i0];
          if (data2 && typeof data2 == "object" && !Array.isArray(data2)) {
            if (data2.deliveryId === undefined) {
              const err5 = {
                instancePath: instancePath + "/messages/" + i0,
                schemaPath: "#/properties/messages/items/required",
                keyword: "required",
                params: { missingProperty: "deliveryId" },
                message: "must have required property '" + "deliveryId" + "'",
              };
              if (vErrors === null) {
                vErrors = [err5];
              } else {
                vErrors.push(err5);
              }
              errors++;
            }
            if (data2.body === undefined) {
              const err6 = {
                instancePath: instancePath + "/messages/" + i0,
                schemaPath: "#/properties/messages/items/required",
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
            if (data2.labels === undefined) {
              const err7 = {
                instancePath: instancePath + "/messages/" + i0,
                schemaPath: "#/properties/messages/items/required",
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
            for (const key1 in data2) {
              if (!(key1 === "deliveryId" || key1 === "body" || key1 === "labels")) {
                const err8 = {
                  instancePath: instancePath + "/messages/" + i0,
                  schemaPath: "#/properties/messages/items/additionalProperties",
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
            if (data2.deliveryId !== undefined) {
              let data3 = data2.deliveryId;
              if (typeof data3 === "string") {
                if (!pattern4.test(data3)) {
                  const err9 = {
                    instancePath: instancePath + "/messages/" + i0 + "/deliveryId",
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
                  instancePath: instancePath + "/messages/" + i0 + "/deliveryId",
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
            if (data2.body !== undefined) {
              let data4 = data2.body;
              if (typeof data4 === "string") {
                if (func15(data4) < 1) {
                  const err11 = {
                    instancePath: instancePath + "/messages/" + i0 + "/body",
                    schemaPath: "#/properties/messages/items/properties/body/minLength",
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
                  instancePath: instancePath + "/messages/" + i0 + "/body",
                  schemaPath: "#/properties/messages/items/properties/body/type",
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
            if (data2.labels !== undefined) {
              if (
                !validate72(data2.labels, {
                  instancePath: instancePath + "/messages/" + i0 + "/labels",
                  parentData: data2,
                  parentDataProperty: "labels",
                  rootData,
                  dynamicAnchors,
                })
              ) {
                vErrors = vErrors === null ? validate72.errors : vErrors.concat(validate72.errors);
                errors = vErrors.length;
              }
            }
          } else {
            const err13 = {
              instancePath: instancePath + "/messages/" + i0,
              schemaPath: "#/properties/messages/items/type",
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
        }
      } else {
        const err14 = {
          instancePath: instancePath + "/messages",
          schemaPath: "#/properties/messages/type",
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
  validate108.errors = vErrors;
  return errors === 0;
}
validate108.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateTurnExecution = validate110;
const schema306 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:session:TurnExecution:1",
  title: "TurnExecution",
  $comment:
    "lifecycle: draft. The design names this shape without fields; the owning feature sets the final fields before it moves to published.",
  description:
    "Run the reserved logical turn once under this fence. An identical retry is the same invocation. Changed input for that turn and fence conflicts. Never relaunch on uncertain dispatch. After native adoption, the new fence starts a new invocation on the same batch, with possiblySeen set when prior disclosure is possible. Reject superseded fences. Verify the canonical digest of TurnContent before use.",
  type: "object",
  additionalProperties: false,
  required: ["logicalTurn", "fence", "batchId", "objectiveRef", "deliveryIds", "turnContentDigest", "possiblySeen"],
  properties: {
    logicalTurn: { $ref: "urn:factory:common:LogicalTurn:1" },
    fence: { $ref: "urn:factory:common:Fence:1" },
    batchId: { $ref: "urn:factory:common:Id:1" },
    objectiveRef: { $ref: "urn:factory:common:Id:1" },
    deliveryIds: {
      description: "The bound deliveries in presentation order.",
      type: "array",
      uniqueItems: true,
      items: { $ref: "urn:factory:common:Id:1" },
    },
    turnContentDigest: { $ref: "urn:factory:common:Digest:1", "x-factory-digest": "canonical" },
    possiblySeen: { type: "boolean" },
    abandonedStagedRequests: { type: "array", items: { $ref: "urn:factory:common:RequestIdentity:1" } },
  },
};
function validate110(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:session:TurnExecution:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate110.evaluated;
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
    if (data.fence === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "fence" },
        message: "must have required property '" + "fence" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.batchId === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "batchId" },
        message: "must have required property '" + "batchId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.objectiveRef === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "objectiveRef" },
        message: "must have required property '" + "objectiveRef" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.deliveryIds === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "deliveryIds" },
        message: "must have required property '" + "deliveryIds" + "'",
      };
      if (vErrors === null) {
        vErrors = [err4];
      } else {
        vErrors.push(err4);
      }
      errors++;
    }
    if (data.turnContentDigest === undefined) {
      const err5 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "turnContentDigest" },
        message: "must have required property '" + "turnContentDigest" + "'",
      };
      if (vErrors === null) {
        vErrors = [err5];
      } else {
        vErrors.push(err5);
      }
      errors++;
    }
    if (data.possiblySeen === undefined) {
      const err6 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "possiblySeen" },
        message: "must have required property '" + "possiblySeen" + "'",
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
          key0 === "logicalTurn" ||
          key0 === "fence" ||
          key0 === "batchId" ||
          key0 === "objectiveRef" ||
          key0 === "deliveryIds" ||
          key0 === "turnContentDigest" ||
          key0 === "possiblySeen" ||
          key0 === "abandonedStagedRequests"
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
    if (data.logicalTurn !== undefined) {
      if (
        !validate30(data.logicalTurn, {
          instancePath: instancePath + "/logicalTurn",
          parentData: data,
          parentDataProperty: "logicalTurn",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate30.errors : vErrors.concat(validate30.errors);
        errors = vErrors.length;
      }
    }
    if (data.fence !== undefined) {
      if (
        !validate23(data.fence, {
          instancePath: instancePath + "/fence",
          parentData: data,
          parentDataProperty: "fence",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate23.errors : vErrors.concat(validate23.errors);
        errors = vErrors.length;
      }
    }
    if (data.batchId !== undefined) {
      let data2 = data.batchId;
      if (typeof data2 === "string") {
        if (!pattern4.test(data2)) {
          const err8 = {
            instancePath: instancePath + "/batchId",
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
          instancePath: instancePath + "/batchId",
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
    if (data.objectiveRef !== undefined) {
      let data3 = data.objectiveRef;
      if (typeof data3 === "string") {
        if (!pattern4.test(data3)) {
          const err10 = {
            instancePath: instancePath + "/objectiveRef",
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
          instancePath: instancePath + "/objectiveRef",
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
    if (data.deliveryIds !== undefined) {
      let data4 = data.deliveryIds;
      if (Array.isArray(data4)) {
        const len0 = data4.length;
        for (let i0 = 0; i0 < len0; i0++) {
          let data5 = data4[i0];
          if (typeof data5 === "string") {
            if (!pattern4.test(data5)) {
              const err12 = {
                instancePath: instancePath + "/deliveryIds/" + i0,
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
              instancePath: instancePath + "/deliveryIds/" + i0,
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
        let i1 = data4.length;
        let j0;
        if (i1 > 1) {
          outer0: for (; i1--; ) {
            for (j0 = i1; j0--; ) {
              if (func0(data4[i1], data4[j0])) {
                const err14 = {
                  instancePath: instancePath + "/deliveryIds",
                  schemaPath: "#/properties/deliveryIds/uniqueItems",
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
          instancePath: instancePath + "/deliveryIds",
          schemaPath: "#/properties/deliveryIds/type",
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
    if (data.turnContentDigest !== undefined) {
      let data6 = data.turnContentDigest;
      if (typeof data6 === "string") {
        if (!pattern10.test(data6)) {
          const err16 = {
            instancePath: instancePath + "/turnContentDigest",
            schemaPath: "urn:factory:common:Digest:1/pattern",
            keyword: "pattern",
            params: { pattern: "^sha256:[0-9a-f]{64}$" },
            message: 'must match pattern "' + "^sha256:[0-9a-f]{64}$" + '"',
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
          instancePath: instancePath + "/turnContentDigest",
          schemaPath: "urn:factory:common:Digest:1/type",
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
    if (data.possiblySeen !== undefined) {
      if (typeof data.possiblySeen !== "boolean") {
        const err18 = {
          instancePath: instancePath + "/possiblySeen",
          schemaPath: "#/properties/possiblySeen/type",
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
    if (data.abandonedStagedRequests !== undefined) {
      let data8 = data.abandonedStagedRequests;
      if (Array.isArray(data8)) {
        const len1 = data8.length;
        for (let i2 = 0; i2 < len1; i2++) {
          if (
            !validate51(data8[i2], {
              instancePath: instancePath + "/abandonedStagedRequests/" + i2,
              parentData: data8,
              parentDataProperty: i2,
              rootData,
              dynamicAnchors,
            })
          ) {
            vErrors = vErrors === null ? validate51.errors : vErrors.concat(validate51.errors);
            errors = vErrors.length;
          }
        }
      } else {
        const err19 = {
          instancePath: instancePath + "/abandonedStagedRequests",
          schemaPath: "#/properties/abandonedStagedRequests/type",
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
  } else {
    const err20 = {
      instancePath,
      schemaPath: "#/type",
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
  validate110.errors = vErrors;
  return errors === 0;
}
validate110.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateTurnExecutionResult = validate44;
export const validateTurnLoss = validate42;
export const validateTurnReservationRequest = validate114;
const schema311 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:session:TurnReservationRequest:1",
  title: "TurnReservationRequest",
  $comment: "lifecycle: draft.",
  description:
    "RunWorkflow supplies a fresh requestId for each reservation or adoption. Replay the same turn for an identical retry in this project. Changed input for that ID conflicts. A new request never returns an abandoned turn, even under the same live fence. For adoption lock and verify the exact prior reservation, a new attempt of the same run at a higher generation and the native continuity or sealed completion evidence. Never allocate on failed adoption.",
  type: "object",
  additionalProperties: false,
  required: ["projectId", "requestId", "assignmentId", "fence"],
  properties: {
    requestId: { $ref: "urn:factory:common:Id:1" },
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    assignmentId: { $ref: "urn:factory:common:AssignmentId:1" },
    fence: { $ref: "urn:factory:common:Fence:1" },
    adoption: {
      type: "object",
      discriminator: { propertyName: "variant" },
      oneOf: [
        {
          type: "object",
          additionalProperties: false,
          required: ["variant", "turn", "priorFence"],
          properties: {
            variant: { const: "adopt_native_resume" },
            turn: { $ref: "urn:factory:common:LogicalTurn:1" },
            priorFence: { $ref: "urn:factory:common:Fence:1" },
          },
        },
        {
          type: "object",
          additionalProperties: false,
          required: ["variant", "turn", "priorFence", "journalDigest"],
          properties: {
            variant: { const: "adopt_completed_journal" },
            turn: { $ref: "urn:factory:common:LogicalTurn:1" },
            priorFence: { $ref: "urn:factory:common:Fence:1" },
            journalDigest: { $ref: "urn:factory:common:Digest:1", "x-factory-digest": "bytes" },
          },
        },
      ],
    },
  },
};
function validate114(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:session:TurnReservationRequest:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate114.evaluated;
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
    if (data.requestId === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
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
    if (data.assignmentId === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "assignmentId" },
        message: "must have required property '" + "assignmentId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.fence === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "fence" },
        message: "must have required property '" + "fence" + "'",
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
          key0 === "requestId" ||
          key0 === "projectId" ||
          key0 === "assignmentId" ||
          key0 === "fence" ||
          key0 === "adoption"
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
    if (data.requestId !== undefined) {
      let data0 = data.requestId;
      if (typeof data0 === "string") {
        if (!pattern4.test(data0)) {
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
    if (data.projectId !== undefined) {
      let data1 = data.projectId;
      if (typeof data1 === "string") {
        if (!pattern4.test(data1)) {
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
    if (data.assignmentId !== undefined) {
      let data2 = data.assignmentId;
      if (typeof data2 === "string") {
        if (!pattern4.test(data2)) {
          const err9 = {
            instancePath: instancePath + "/assignmentId",
            schemaPath: "urn:factory:common:AssignmentId:1/pattern",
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
          instancePath: instancePath + "/assignmentId",
          schemaPath: "urn:factory:common:AssignmentId:1/type",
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
    if (data.fence !== undefined) {
      if (
        !validate23(data.fence, {
          instancePath: instancePath + "/fence",
          parentData: data,
          parentDataProperty: "fence",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate23.errors : vErrors.concat(validate23.errors);
        errors = vErrors.length;
      }
    }
    if (data.adoption !== undefined) {
      let data4 = data.adoption;
      if (data4 && typeof data4 == "object" && !Array.isArray(data4)) {
        const tag0 = data4.variant;
        if (typeof tag0 == "string") {
          if (tag0 === "adopt_native_resume") {
            if (data4 && typeof data4 == "object" && !Array.isArray(data4)) {
              if (data4.variant === undefined) {
                const err11 = {
                  instancePath: instancePath + "/adoption",
                  schemaPath: "#/properties/adoption/oneOf/0/required",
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
              if (data4.turn === undefined) {
                const err12 = {
                  instancePath: instancePath + "/adoption",
                  schemaPath: "#/properties/adoption/oneOf/0/required",
                  keyword: "required",
                  params: { missingProperty: "turn" },
                  message: "must have required property '" + "turn" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err12];
                } else {
                  vErrors.push(err12);
                }
                errors++;
              }
              if (data4.priorFence === undefined) {
                const err13 = {
                  instancePath: instancePath + "/adoption",
                  schemaPath: "#/properties/adoption/oneOf/0/required",
                  keyword: "required",
                  params: { missingProperty: "priorFence" },
                  message: "must have required property '" + "priorFence" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err13];
                } else {
                  vErrors.push(err13);
                }
                errors++;
              }
              for (const key1 in data4) {
                if (!(key1 === "variant" || key1 === "turn" || key1 === "priorFence")) {
                  const err14 = {
                    instancePath: instancePath + "/adoption",
                    schemaPath: "#/properties/adoption/oneOf/0/additionalProperties",
                    keyword: "additionalProperties",
                    params: { additionalProperty: key1 },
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
              if (data4.variant !== undefined) {
                if ("adopt_native_resume" !== data4.variant) {
                  const err15 = {
                    instancePath: instancePath + "/adoption/variant",
                    schemaPath: "#/properties/adoption/oneOf/0/properties/variant/const",
                    keyword: "const",
                    params: { allowedValue: "adopt_native_resume" },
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
              if (data4.turn !== undefined) {
                if (
                  !validate30(data4.turn, {
                    instancePath: instancePath + "/adoption/turn",
                    parentData: data4,
                    parentDataProperty: "turn",
                    rootData,
                    dynamicAnchors,
                  })
                ) {
                  vErrors = vErrors === null ? validate30.errors : vErrors.concat(validate30.errors);
                  errors = vErrors.length;
                }
              }
              if (data4.priorFence !== undefined) {
                if (
                  !validate23(data4.priorFence, {
                    instancePath: instancePath + "/adoption/priorFence",
                    parentData: data4,
                    parentDataProperty: "priorFence",
                    rootData,
                    dynamicAnchors,
                  })
                ) {
                  vErrors = vErrors === null ? validate23.errors : vErrors.concat(validate23.errors);
                  errors = vErrors.length;
                }
              }
            } else {
              const err16 = {
                instancePath: instancePath + "/adoption",
                schemaPath: "#/properties/adoption/oneOf/0/type",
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
            var props0 = true;
          } else if (tag0 === "adopt_completed_journal") {
            if (data4 && typeof data4 == "object" && !Array.isArray(data4)) {
              if (data4.variant === undefined) {
                const err17 = {
                  instancePath: instancePath + "/adoption",
                  schemaPath: "#/properties/adoption/oneOf/1/required",
                  keyword: "required",
                  params: { missingProperty: "variant" },
                  message: "must have required property '" + "variant" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err17];
                } else {
                  vErrors.push(err17);
                }
                errors++;
              }
              if (data4.turn === undefined) {
                const err18 = {
                  instancePath: instancePath + "/adoption",
                  schemaPath: "#/properties/adoption/oneOf/1/required",
                  keyword: "required",
                  params: { missingProperty: "turn" },
                  message: "must have required property '" + "turn" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err18];
                } else {
                  vErrors.push(err18);
                }
                errors++;
              }
              if (data4.priorFence === undefined) {
                const err19 = {
                  instancePath: instancePath + "/adoption",
                  schemaPath: "#/properties/adoption/oneOf/1/required",
                  keyword: "required",
                  params: { missingProperty: "priorFence" },
                  message: "must have required property '" + "priorFence" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err19];
                } else {
                  vErrors.push(err19);
                }
                errors++;
              }
              if (data4.journalDigest === undefined) {
                const err20 = {
                  instancePath: instancePath + "/adoption",
                  schemaPath: "#/properties/adoption/oneOf/1/required",
                  keyword: "required",
                  params: { missingProperty: "journalDigest" },
                  message: "must have required property '" + "journalDigest" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err20];
                } else {
                  vErrors.push(err20);
                }
                errors++;
              }
              for (const key2 in data4) {
                if (!(key2 === "variant" || key2 === "turn" || key2 === "priorFence" || key2 === "journalDigest")) {
                  const err21 = {
                    instancePath: instancePath + "/adoption",
                    schemaPath: "#/properties/adoption/oneOf/1/additionalProperties",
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
              if (data4.variant !== undefined) {
                if ("adopt_completed_journal" !== data4.variant) {
                  const err22 = {
                    instancePath: instancePath + "/adoption/variant",
                    schemaPath: "#/properties/adoption/oneOf/1/properties/variant/const",
                    keyword: "const",
                    params: { allowedValue: "adopt_completed_journal" },
                    message: "must be equal to constant",
                  };
                  if (vErrors === null) {
                    vErrors = [err22];
                  } else {
                    vErrors.push(err22);
                  }
                  errors++;
                }
              }
              if (data4.turn !== undefined) {
                if (
                  !validate30(data4.turn, {
                    instancePath: instancePath + "/adoption/turn",
                    parentData: data4,
                    parentDataProperty: "turn",
                    rootData,
                    dynamicAnchors,
                  })
                ) {
                  vErrors = vErrors === null ? validate30.errors : vErrors.concat(validate30.errors);
                  errors = vErrors.length;
                }
              }
              if (data4.priorFence !== undefined) {
                if (
                  !validate23(data4.priorFence, {
                    instancePath: instancePath + "/adoption/priorFence",
                    parentData: data4,
                    parentDataProperty: "priorFence",
                    rootData,
                    dynamicAnchors,
                  })
                ) {
                  vErrors = vErrors === null ? validate23.errors : vErrors.concat(validate23.errors);
                  errors = vErrors.length;
                }
              }
              if (data4.journalDigest !== undefined) {
                let data11 = data4.journalDigest;
                if (typeof data11 === "string") {
                  if (!pattern10.test(data11)) {
                    const err23 = {
                      instancePath: instancePath + "/adoption/journalDigest",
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
                    instancePath: instancePath + "/adoption/journalDigest",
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
            } else {
              const err25 = {
                instancePath: instancePath + "/adoption",
                schemaPath: "#/properties/adoption/oneOf/1/type",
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
          } else {
            const err26 = {
              instancePath: instancePath + "/adoption",
              schemaPath: "#/properties/adoption/discriminator",
              keyword: "discriminator",
              params: { error: "mapping", tag: "variant", tagValue: tag0 },
              message: 'value of tag "variant" must be in oneOf',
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
            instancePath: instancePath + "/adoption",
            schemaPath: "#/properties/adoption/discriminator",
            keyword: "discriminator",
            params: { error: "tag", tag: "variant", tagValue: tag0 },
            message: 'tag "variant" must be string',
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
          instancePath: instancePath + "/adoption",
          schemaPath: "#/properties/adoption/type",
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
  validate114.errors = vErrors;
  return errors === 0;
}
validate114.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateUntrustedReproduction = validate120;
const schema316 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:session:UntrustedReproduction:1",
  title: "UntrustedReproduction",
  $comment: "lifecycle: draft.",
  description: "A claim by untrusted code. It can allow a writer to start. It never authorizes approval or shipping.",
  type: "object",
  additionalProperties: false,
  required: ["resultDigest", "outcome"],
  properties: {
    resultDigest: { $ref: "urn:factory:common:Digest:1", "x-factory-digest": "canonical" },
    outcome: {
      type: "object",
      discriminator: { propertyName: "variant" },
      oneOf: [
        {
          type: "object",
          additionalProperties: false,
          required: ["variant", "reason"],
          properties: {
            variant: { const: "refused" },
            reason: {
              type: "string",
              enum: [
                "invalid_test",
                "test_present",
                "test_changed",
                "withheld",
                "cancelled",
                "cleanup_failed",
                "timeout",
                "inconclusive",
                "already_passes",
                "still_fails",
                "proof_mismatch",
                "unavailable",
              ],
            },
          },
        },
        {
          type: "object",
          additionalProperties: false,
          required: ["variant", "baseRevision", "path", "testDigest", "runnerDigest", "name", "line", "column"],
          properties: {
            variant: { const: "red" },
            baseRevision: { type: "string", pattern: "^([0-9a-f]{40}|[0-9a-f]{64})$" },
            path: { type: "string", minLength: 1, maxLength: 240 },
            testDigest: { $ref: "urn:factory:common:Digest:1", "x-factory-digest": "bytes" },
            runnerDigest: { $ref: "urn:factory:common:Digest:1", "x-factory-digest": "canonical" },
            name: { type: "string", pattern: "^[a-zA-Z0-9][a-zA-Z0-9 ._-]{0,95}$" },
            line: { type: "integer", minimum: 1, maximum: 65536 },
            column: { type: "integer", minimum: 1, maximum: 65536 },
          },
        },
      ],
    },
  },
};
const pattern261 = new RegExp("^[a-zA-Z0-9][a-zA-Z0-9 ._-]{0,95}$", "u");
function validate120(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:session:UntrustedReproduction:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate120.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (data && typeof data == "object" && !Array.isArray(data)) {
    if (data.resultDigest === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "resultDigest" },
        message: "must have required property '" + "resultDigest" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.outcome === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "outcome" },
        message: "must have required property '" + "outcome" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "resultDigest" || key0 === "outcome")) {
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
    if (data.resultDigest !== undefined) {
      let data0 = data.resultDigest;
      if (typeof data0 === "string") {
        if (!pattern10.test(data0)) {
          const err3 = {
            instancePath: instancePath + "/resultDigest",
            schemaPath: "urn:factory:common:Digest:1/pattern",
            keyword: "pattern",
            params: { pattern: "^sha256:[0-9a-f]{64}$" },
            message: 'must match pattern "' + "^sha256:[0-9a-f]{64}$" + '"',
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
          instancePath: instancePath + "/resultDigest",
          schemaPath: "urn:factory:common:Digest:1/type",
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
    if (data.outcome !== undefined) {
      let data1 = data.outcome;
      if (data1 && typeof data1 == "object" && !Array.isArray(data1)) {
        const tag0 = data1.variant;
        if (typeof tag0 == "string") {
          if (tag0 === "refused") {
            if (data1 && typeof data1 == "object" && !Array.isArray(data1)) {
              if (data1.variant === undefined) {
                const err5 = {
                  instancePath: instancePath + "/outcome",
                  schemaPath: "#/properties/outcome/oneOf/0/required",
                  keyword: "required",
                  params: { missingProperty: "variant" },
                  message: "must have required property '" + "variant" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err5];
                } else {
                  vErrors.push(err5);
                }
                errors++;
              }
              if (data1.reason === undefined) {
                const err6 = {
                  instancePath: instancePath + "/outcome",
                  schemaPath: "#/properties/outcome/oneOf/0/required",
                  keyword: "required",
                  params: { missingProperty: "reason" },
                  message: "must have required property '" + "reason" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err6];
                } else {
                  vErrors.push(err6);
                }
                errors++;
              }
              for (const key1 in data1) {
                if (!(key1 === "variant" || key1 === "reason")) {
                  const err7 = {
                    instancePath: instancePath + "/outcome",
                    schemaPath: "#/properties/outcome/oneOf/0/additionalProperties",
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
                if ("refused" !== data1.variant) {
                  const err8 = {
                    instancePath: instancePath + "/outcome/variant",
                    schemaPath: "#/properties/outcome/oneOf/0/properties/variant/const",
                    keyword: "const",
                    params: { allowedValue: "refused" },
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
              if (data1.reason !== undefined) {
                let data3 = data1.reason;
                if (typeof data3 !== "string") {
                  const err9 = {
                    instancePath: instancePath + "/outcome/reason",
                    schemaPath: "#/properties/outcome/oneOf/0/properties/reason/type",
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
                    data3 === "invalid_test" ||
                    data3 === "test_present" ||
                    data3 === "test_changed" ||
                    data3 === "withheld" ||
                    data3 === "cancelled" ||
                    data3 === "cleanup_failed" ||
                    data3 === "timeout" ||
                    data3 === "inconclusive" ||
                    data3 === "already_passes" ||
                    data3 === "still_fails" ||
                    data3 === "proof_mismatch" ||
                    data3 === "unavailable"
                  )
                ) {
                  const err10 = {
                    instancePath: instancePath + "/outcome/reason",
                    schemaPath: "#/properties/outcome/oneOf/0/properties/reason/enum",
                    keyword: "enum",
                    params: { allowedValues: schema316.properties.outcome.oneOf[0].properties.reason.enum },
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
                instancePath: instancePath + "/outcome",
                schemaPath: "#/properties/outcome/oneOf/0/type",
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
          } else if (tag0 === "red") {
            if (data1 && typeof data1 == "object" && !Array.isArray(data1)) {
              if (data1.variant === undefined) {
                const err12 = {
                  instancePath: instancePath + "/outcome",
                  schemaPath: "#/properties/outcome/oneOf/1/required",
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
              if (data1.baseRevision === undefined) {
                const err13 = {
                  instancePath: instancePath + "/outcome",
                  schemaPath: "#/properties/outcome/oneOf/1/required",
                  keyword: "required",
                  params: { missingProperty: "baseRevision" },
                  message: "must have required property '" + "baseRevision" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err13];
                } else {
                  vErrors.push(err13);
                }
                errors++;
              }
              if (data1.path === undefined) {
                const err14 = {
                  instancePath: instancePath + "/outcome",
                  schemaPath: "#/properties/outcome/oneOf/1/required",
                  keyword: "required",
                  params: { missingProperty: "path" },
                  message: "must have required property '" + "path" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err14];
                } else {
                  vErrors.push(err14);
                }
                errors++;
              }
              if (data1.testDigest === undefined) {
                const err15 = {
                  instancePath: instancePath + "/outcome",
                  schemaPath: "#/properties/outcome/oneOf/1/required",
                  keyword: "required",
                  params: { missingProperty: "testDigest" },
                  message: "must have required property '" + "testDigest" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err15];
                } else {
                  vErrors.push(err15);
                }
                errors++;
              }
              if (data1.runnerDigest === undefined) {
                const err16 = {
                  instancePath: instancePath + "/outcome",
                  schemaPath: "#/properties/outcome/oneOf/1/required",
                  keyword: "required",
                  params: { missingProperty: "runnerDigest" },
                  message: "must have required property '" + "runnerDigest" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err16];
                } else {
                  vErrors.push(err16);
                }
                errors++;
              }
              if (data1.name === undefined) {
                const err17 = {
                  instancePath: instancePath + "/outcome",
                  schemaPath: "#/properties/outcome/oneOf/1/required",
                  keyword: "required",
                  params: { missingProperty: "name" },
                  message: "must have required property '" + "name" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err17];
                } else {
                  vErrors.push(err17);
                }
                errors++;
              }
              if (data1.line === undefined) {
                const err18 = {
                  instancePath: instancePath + "/outcome",
                  schemaPath: "#/properties/outcome/oneOf/1/required",
                  keyword: "required",
                  params: { missingProperty: "line" },
                  message: "must have required property '" + "line" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err18];
                } else {
                  vErrors.push(err18);
                }
                errors++;
              }
              if (data1.column === undefined) {
                const err19 = {
                  instancePath: instancePath + "/outcome",
                  schemaPath: "#/properties/outcome/oneOf/1/required",
                  keyword: "required",
                  params: { missingProperty: "column" },
                  message: "must have required property '" + "column" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err19];
                } else {
                  vErrors.push(err19);
                }
                errors++;
              }
              for (const key2 in data1) {
                if (
                  !(
                    key2 === "variant" ||
                    key2 === "baseRevision" ||
                    key2 === "path" ||
                    key2 === "testDigest" ||
                    key2 === "runnerDigest" ||
                    key2 === "name" ||
                    key2 === "line" ||
                    key2 === "column"
                  )
                ) {
                  const err20 = {
                    instancePath: instancePath + "/outcome",
                    schemaPath: "#/properties/outcome/oneOf/1/additionalProperties",
                    keyword: "additionalProperties",
                    params: { additionalProperty: key2 },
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
              if (data1.variant !== undefined) {
                if ("red" !== data1.variant) {
                  const err21 = {
                    instancePath: instancePath + "/outcome/variant",
                    schemaPath: "#/properties/outcome/oneOf/1/properties/variant/const",
                    keyword: "const",
                    params: { allowedValue: "red" },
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
              if (data1.baseRevision !== undefined) {
                let data5 = data1.baseRevision;
                if (typeof data5 === "string") {
                  if (!pattern104.test(data5)) {
                    const err22 = {
                      instancePath: instancePath + "/outcome/baseRevision",
                      schemaPath: "#/properties/outcome/oneOf/1/properties/baseRevision/pattern",
                      keyword: "pattern",
                      params: { pattern: "^([0-9a-f]{40}|[0-9a-f]{64})$" },
                      message: 'must match pattern "' + "^([0-9a-f]{40}|[0-9a-f]{64})$" + '"',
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
                    instancePath: instancePath + "/outcome/baseRevision",
                    schemaPath: "#/properties/outcome/oneOf/1/properties/baseRevision/type",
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
              if (data1.path !== undefined) {
                let data6 = data1.path;
                if (typeof data6 === "string") {
                  if (func15(data6) > 240) {
                    const err24 = {
                      instancePath: instancePath + "/outcome/path",
                      schemaPath: "#/properties/outcome/oneOf/1/properties/path/maxLength",
                      keyword: "maxLength",
                      params: { limit: 240 },
                      message: "must NOT have more than 240 characters",
                    };
                    if (vErrors === null) {
                      vErrors = [err24];
                    } else {
                      vErrors.push(err24);
                    }
                    errors++;
                  }
                  if (func15(data6) < 1) {
                    const err25 = {
                      instancePath: instancePath + "/outcome/path",
                      schemaPath: "#/properties/outcome/oneOf/1/properties/path/minLength",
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
                    instancePath: instancePath + "/outcome/path",
                    schemaPath: "#/properties/outcome/oneOf/1/properties/path/type",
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
              if (data1.testDigest !== undefined) {
                let data7 = data1.testDigest;
                if (typeof data7 === "string") {
                  if (!pattern10.test(data7)) {
                    const err27 = {
                      instancePath: instancePath + "/outcome/testDigest",
                      schemaPath: "urn:factory:common:Digest:1/pattern",
                      keyword: "pattern",
                      params: { pattern: "^sha256:[0-9a-f]{64}$" },
                      message: 'must match pattern "' + "^sha256:[0-9a-f]{64}$" + '"',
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
                    instancePath: instancePath + "/outcome/testDigest",
                    schemaPath: "urn:factory:common:Digest:1/type",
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
              if (data1.runnerDigest !== undefined) {
                let data8 = data1.runnerDigest;
                if (typeof data8 === "string") {
                  if (!pattern10.test(data8)) {
                    const err29 = {
                      instancePath: instancePath + "/outcome/runnerDigest",
                      schemaPath: "urn:factory:common:Digest:1/pattern",
                      keyword: "pattern",
                      params: { pattern: "^sha256:[0-9a-f]{64}$" },
                      message: 'must match pattern "' + "^sha256:[0-9a-f]{64}$" + '"',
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
                    instancePath: instancePath + "/outcome/runnerDigest",
                    schemaPath: "urn:factory:common:Digest:1/type",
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
              if (data1.name !== undefined) {
                let data9 = data1.name;
                if (typeof data9 === "string") {
                  if (!pattern261.test(data9)) {
                    const err31 = {
                      instancePath: instancePath + "/outcome/name",
                      schemaPath: "#/properties/outcome/oneOf/1/properties/name/pattern",
                      keyword: "pattern",
                      params: { pattern: "^[a-zA-Z0-9][a-zA-Z0-9 ._-]{0,95}$" },
                      message: 'must match pattern "' + "^[a-zA-Z0-9][a-zA-Z0-9 ._-]{0,95}$" + '"',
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
                    instancePath: instancePath + "/outcome/name",
                    schemaPath: "#/properties/outcome/oneOf/1/properties/name/type",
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
              if (data1.line !== undefined) {
                let data10 = data1.line;
                if (!(typeof data10 == "number" && !(data10 % 1) && !isNaN(data10) && isFinite(data10))) {
                  const err33 = {
                    instancePath: instancePath + "/outcome/line",
                    schemaPath: "#/properties/outcome/oneOf/1/properties/line/type",
                    keyword: "type",
                    params: { type: "integer" },
                    message: "must be integer",
                  };
                  if (vErrors === null) {
                    vErrors = [err33];
                  } else {
                    vErrors.push(err33);
                  }
                  errors++;
                }
                if (typeof data10 == "number" && isFinite(data10)) {
                  if (data10 > 65536 || isNaN(data10)) {
                    const err34 = {
                      instancePath: instancePath + "/outcome/line",
                      schemaPath: "#/properties/outcome/oneOf/1/properties/line/maximum",
                      keyword: "maximum",
                      params: { comparison: "<=", limit: 65536 },
                      message: "must be <= 65536",
                    };
                    if (vErrors === null) {
                      vErrors = [err34];
                    } else {
                      vErrors.push(err34);
                    }
                    errors++;
                  }
                  if (data10 < 1 || isNaN(data10)) {
                    const err35 = {
                      instancePath: instancePath + "/outcome/line",
                      schemaPath: "#/properties/outcome/oneOf/1/properties/line/minimum",
                      keyword: "minimum",
                      params: { comparison: ">=", limit: 1 },
                      message: "must be >= 1",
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
              if (data1.column !== undefined) {
                let data11 = data1.column;
                if (!(typeof data11 == "number" && !(data11 % 1) && !isNaN(data11) && isFinite(data11))) {
                  const err36 = {
                    instancePath: instancePath + "/outcome/column",
                    schemaPath: "#/properties/outcome/oneOf/1/properties/column/type",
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
                  if (data11 > 65536 || isNaN(data11)) {
                    const err37 = {
                      instancePath: instancePath + "/outcome/column",
                      schemaPath: "#/properties/outcome/oneOf/1/properties/column/maximum",
                      keyword: "maximum",
                      params: { comparison: "<=", limit: 65536 },
                      message: "must be <= 65536",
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
                      instancePath: instancePath + "/outcome/column",
                      schemaPath: "#/properties/outcome/oneOf/1/properties/column/minimum",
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
                instancePath: instancePath + "/outcome",
                schemaPath: "#/properties/outcome/oneOf/1/type",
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
              instancePath: instancePath + "/outcome",
              schemaPath: "#/properties/outcome/discriminator",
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
            instancePath: instancePath + "/outcome",
            schemaPath: "#/properties/outcome/discriminator",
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
          instancePath: instancePath + "/outcome",
          schemaPath: "#/properties/outcome/type",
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
  validate120.errors = vErrors;
  return errors === 0;
}
validate120.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateWorkerStatus = validate121;
const schema320 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:session:WorkerStatus:1",
  title: "WorkerStatus",
  $comment: "lifecycle: draft.",
  description:
    "One answer per configured profile. Ready pins still match the isolation check. Scheduling compares them with the selected release and the host checks again at launch.",
  type: "object",
  additionalProperties: false,
  required: ["projectId", "hostId", "profiles"],
  properties: {
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    hostId: { $ref: "urn:factory:common:Id:1" },
    profiles: {
      type: "array",
      items: {
        type: "object",
        discriminator: { propertyName: "variant" },
        oneOf: [
          {
            type: "object",
            additionalProperties: false,
            required: [
              "variant",
              "profileId",
              "provider",
              "providerAccountRef",
              "pollQuota",
              "adapterVersion",
              "cliVersion",
              "cliDigest",
              "configDigest",
            ],
            properties: {
              variant: { const: "ready" },
              profileId: { $ref: "urn:factory:common:Id:1" },
              provider: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
              providerAccountRef: { $ref: "urn:factory:common:Id:1" },
              pollQuota: { type: "boolean" },
              adapterVersion: { $ref: "urn:factory:common:Id:1" },
              cliVersion: { $ref: "urn:factory:common:Id:1" },
              cliDigest: { $ref: "urn:factory:common:Digest:1", "x-factory-digest": "bytes" },
              configDigest: { $ref: "urn:factory:common:Digest:1", "x-factory-digest": "canonical" },
            },
          },
          {
            type: "object",
            additionalProperties: false,
            required: ["variant", "profileId", "reason"],
            properties: {
              variant: { const: "refused" },
              profileId: { $ref: "urn:factory:common:Id:1" },
              reason: { type: "string", enum: ["check_missing", "program_changed", "program_unavailable"] },
            },
          },
        ],
      },
    },
  },
};
function validate121(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:session:WorkerStatus:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate121.evaluated;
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
    if (data.hostId === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "hostId" },
        message: "must have required property '" + "hostId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.profiles === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "profiles" },
        message: "must have required property '" + "profiles" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "projectId" || key0 === "hostId" || key0 === "profiles")) {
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
    if (data.hostId !== undefined) {
      let data1 = data.hostId;
      if (typeof data1 === "string") {
        if (!pattern4.test(data1)) {
          const err6 = {
            instancePath: instancePath + "/hostId",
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
          instancePath: instancePath + "/hostId",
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
    if (data.profiles !== undefined) {
      let data2 = data.profiles;
      if (Array.isArray(data2)) {
        const len0 = data2.length;
        for (let i0 = 0; i0 < len0; i0++) {
          let data3 = data2[i0];
          if (data3 && typeof data3 == "object" && !Array.isArray(data3)) {
            const tag0 = data3.variant;
            if (typeof tag0 == "string") {
              if (tag0 === "ready") {
                if (data3 && typeof data3 == "object" && !Array.isArray(data3)) {
                  if (data3.variant === undefined) {
                    const err8 = {
                      instancePath: instancePath + "/profiles/" + i0,
                      schemaPath: "#/properties/profiles/items/oneOf/0/required",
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
                  if (data3.profileId === undefined) {
                    const err9 = {
                      instancePath: instancePath + "/profiles/" + i0,
                      schemaPath: "#/properties/profiles/items/oneOf/0/required",
                      keyword: "required",
                      params: { missingProperty: "profileId" },
                      message: "must have required property '" + "profileId" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err9];
                    } else {
                      vErrors.push(err9);
                    }
                    errors++;
                  }
                  if (data3.provider === undefined) {
                    const err10 = {
                      instancePath: instancePath + "/profiles/" + i0,
                      schemaPath: "#/properties/profiles/items/oneOf/0/required",
                      keyword: "required",
                      params: { missingProperty: "provider" },
                      message: "must have required property '" + "provider" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err10];
                    } else {
                      vErrors.push(err10);
                    }
                    errors++;
                  }
                  if (data3.providerAccountRef === undefined) {
                    const err11 = {
                      instancePath: instancePath + "/profiles/" + i0,
                      schemaPath: "#/properties/profiles/items/oneOf/0/required",
                      keyword: "required",
                      params: { missingProperty: "providerAccountRef" },
                      message: "must have required property '" + "providerAccountRef" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err11];
                    } else {
                      vErrors.push(err11);
                    }
                    errors++;
                  }
                  if (data3.pollQuota === undefined) {
                    const err12 = {
                      instancePath: instancePath + "/profiles/" + i0,
                      schemaPath: "#/properties/profiles/items/oneOf/0/required",
                      keyword: "required",
                      params: { missingProperty: "pollQuota" },
                      message: "must have required property '" + "pollQuota" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err12];
                    } else {
                      vErrors.push(err12);
                    }
                    errors++;
                  }
                  if (data3.adapterVersion === undefined) {
                    const err13 = {
                      instancePath: instancePath + "/profiles/" + i0,
                      schemaPath: "#/properties/profiles/items/oneOf/0/required",
                      keyword: "required",
                      params: { missingProperty: "adapterVersion" },
                      message: "must have required property '" + "adapterVersion" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err13];
                    } else {
                      vErrors.push(err13);
                    }
                    errors++;
                  }
                  if (data3.cliVersion === undefined) {
                    const err14 = {
                      instancePath: instancePath + "/profiles/" + i0,
                      schemaPath: "#/properties/profiles/items/oneOf/0/required",
                      keyword: "required",
                      params: { missingProperty: "cliVersion" },
                      message: "must have required property '" + "cliVersion" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err14];
                    } else {
                      vErrors.push(err14);
                    }
                    errors++;
                  }
                  if (data3.cliDigest === undefined) {
                    const err15 = {
                      instancePath: instancePath + "/profiles/" + i0,
                      schemaPath: "#/properties/profiles/items/oneOf/0/required",
                      keyword: "required",
                      params: { missingProperty: "cliDigest" },
                      message: "must have required property '" + "cliDigest" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err15];
                    } else {
                      vErrors.push(err15);
                    }
                    errors++;
                  }
                  if (data3.configDigest === undefined) {
                    const err16 = {
                      instancePath: instancePath + "/profiles/" + i0,
                      schemaPath: "#/properties/profiles/items/oneOf/0/required",
                      keyword: "required",
                      params: { missingProperty: "configDigest" },
                      message: "must have required property '" + "configDigest" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err16];
                    } else {
                      vErrors.push(err16);
                    }
                    errors++;
                  }
                  for (const key1 in data3) {
                    if (!func1.call(schema320.properties.profiles.items.oneOf[0].properties, key1)) {
                      const err17 = {
                        instancePath: instancePath + "/profiles/" + i0,
                        schemaPath: "#/properties/profiles/items/oneOf/0/additionalProperties",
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
                  if (data3.variant !== undefined) {
                    if ("ready" !== data3.variant) {
                      const err18 = {
                        instancePath: instancePath + "/profiles/" + i0 + "/variant",
                        schemaPath: "#/properties/profiles/items/oneOf/0/properties/variant/const",
                        keyword: "const",
                        params: { allowedValue: "ready" },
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
                  if (data3.profileId !== undefined) {
                    let data5 = data3.profileId;
                    if (typeof data5 === "string") {
                      if (!pattern4.test(data5)) {
                        const err19 = {
                          instancePath: instancePath + "/profiles/" + i0 + "/profileId",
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
                        instancePath: instancePath + "/profiles/" + i0 + "/profileId",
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
                  if (data3.provider !== undefined) {
                    let data6 = data3.provider;
                    if (typeof data6 === "string") {
                      if (!pattern9.test(data6)) {
                        const err21 = {
                          instancePath: instancePath + "/profiles/" + i0 + "/provider",
                          schemaPath: "#/properties/profiles/items/oneOf/0/properties/provider/pattern",
                          keyword: "pattern",
                          params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                          message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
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
                        instancePath: instancePath + "/profiles/" + i0 + "/provider",
                        schemaPath: "#/properties/profiles/items/oneOf/0/properties/provider/type",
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
                  if (data3.providerAccountRef !== undefined) {
                    let data7 = data3.providerAccountRef;
                    if (typeof data7 === "string") {
                      if (!pattern4.test(data7)) {
                        const err23 = {
                          instancePath: instancePath + "/profiles/" + i0 + "/providerAccountRef",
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
                        instancePath: instancePath + "/profiles/" + i0 + "/providerAccountRef",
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
                  if (data3.pollQuota !== undefined) {
                    if (typeof data3.pollQuota !== "boolean") {
                      const err25 = {
                        instancePath: instancePath + "/profiles/" + i0 + "/pollQuota",
                        schemaPath: "#/properties/profiles/items/oneOf/0/properties/pollQuota/type",
                        keyword: "type",
                        params: { type: "boolean" },
                        message: "must be boolean",
                      };
                      if (vErrors === null) {
                        vErrors = [err25];
                      } else {
                        vErrors.push(err25);
                      }
                      errors++;
                    }
                  }
                  if (data3.adapterVersion !== undefined) {
                    let data9 = data3.adapterVersion;
                    if (typeof data9 === "string") {
                      if (!pattern4.test(data9)) {
                        const err26 = {
                          instancePath: instancePath + "/profiles/" + i0 + "/adapterVersion",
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
                        instancePath: instancePath + "/profiles/" + i0 + "/adapterVersion",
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
                  if (data3.cliVersion !== undefined) {
                    let data10 = data3.cliVersion;
                    if (typeof data10 === "string") {
                      if (!pattern4.test(data10)) {
                        const err28 = {
                          instancePath: instancePath + "/profiles/" + i0 + "/cliVersion",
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
                        instancePath: instancePath + "/profiles/" + i0 + "/cliVersion",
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
                  if (data3.cliDigest !== undefined) {
                    let data11 = data3.cliDigest;
                    if (typeof data11 === "string") {
                      if (!pattern10.test(data11)) {
                        const err30 = {
                          instancePath: instancePath + "/profiles/" + i0 + "/cliDigest",
                          schemaPath: "urn:factory:common:Digest:1/pattern",
                          keyword: "pattern",
                          params: { pattern: "^sha256:[0-9a-f]{64}$" },
                          message: 'must match pattern "' + "^sha256:[0-9a-f]{64}$" + '"',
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
                        instancePath: instancePath + "/profiles/" + i0 + "/cliDigest",
                        schemaPath: "urn:factory:common:Digest:1/type",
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
                  if (data3.configDigest !== undefined) {
                    let data12 = data3.configDigest;
                    if (typeof data12 === "string") {
                      if (!pattern10.test(data12)) {
                        const err32 = {
                          instancePath: instancePath + "/profiles/" + i0 + "/configDigest",
                          schemaPath: "urn:factory:common:Digest:1/pattern",
                          keyword: "pattern",
                          params: { pattern: "^sha256:[0-9a-f]{64}$" },
                          message: 'must match pattern "' + "^sha256:[0-9a-f]{64}$" + '"',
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
                        instancePath: instancePath + "/profiles/" + i0 + "/configDigest",
                        schemaPath: "urn:factory:common:Digest:1/type",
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
                    instancePath: instancePath + "/profiles/" + i0,
                    schemaPath: "#/properties/profiles/items/oneOf/0/type",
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
                var props0 = true;
              } else if (tag0 === "refused") {
                if (data3 && typeof data3 == "object" && !Array.isArray(data3)) {
                  if (data3.variant === undefined) {
                    const err35 = {
                      instancePath: instancePath + "/profiles/" + i0,
                      schemaPath: "#/properties/profiles/items/oneOf/1/required",
                      keyword: "required",
                      params: { missingProperty: "variant" },
                      message: "must have required property '" + "variant" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err35];
                    } else {
                      vErrors.push(err35);
                    }
                    errors++;
                  }
                  if (data3.profileId === undefined) {
                    const err36 = {
                      instancePath: instancePath + "/profiles/" + i0,
                      schemaPath: "#/properties/profiles/items/oneOf/1/required",
                      keyword: "required",
                      params: { missingProperty: "profileId" },
                      message: "must have required property '" + "profileId" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err36];
                    } else {
                      vErrors.push(err36);
                    }
                    errors++;
                  }
                  if (data3.reason === undefined) {
                    const err37 = {
                      instancePath: instancePath + "/profiles/" + i0,
                      schemaPath: "#/properties/profiles/items/oneOf/1/required",
                      keyword: "required",
                      params: { missingProperty: "reason" },
                      message: "must have required property '" + "reason" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err37];
                    } else {
                      vErrors.push(err37);
                    }
                    errors++;
                  }
                  for (const key2 in data3) {
                    if (!(key2 === "variant" || key2 === "profileId" || key2 === "reason")) {
                      const err38 = {
                        instancePath: instancePath + "/profiles/" + i0,
                        schemaPath: "#/properties/profiles/items/oneOf/1/additionalProperties",
                        keyword: "additionalProperties",
                        params: { additionalProperty: key2 },
                        message: "must NOT have additional properties",
                      };
                      if (vErrors === null) {
                        vErrors = [err38];
                      } else {
                        vErrors.push(err38);
                      }
                      errors++;
                    }
                  }
                  if (data3.variant !== undefined) {
                    if ("refused" !== data3.variant) {
                      const err39 = {
                        instancePath: instancePath + "/profiles/" + i0 + "/variant",
                        schemaPath: "#/properties/profiles/items/oneOf/1/properties/variant/const",
                        keyword: "const",
                        params: { allowedValue: "refused" },
                        message: "must be equal to constant",
                      };
                      if (vErrors === null) {
                        vErrors = [err39];
                      } else {
                        vErrors.push(err39);
                      }
                      errors++;
                    }
                  }
                  if (data3.profileId !== undefined) {
                    let data14 = data3.profileId;
                    if (typeof data14 === "string") {
                      if (!pattern4.test(data14)) {
                        const err40 = {
                          instancePath: instancePath + "/profiles/" + i0 + "/profileId",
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
                        instancePath: instancePath + "/profiles/" + i0 + "/profileId",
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
                  if (data3.reason !== undefined) {
                    let data15 = data3.reason;
                    if (typeof data15 !== "string") {
                      const err42 = {
                        instancePath: instancePath + "/profiles/" + i0 + "/reason",
                        schemaPath: "#/properties/profiles/items/oneOf/1/properties/reason/type",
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
                      !(data15 === "check_missing" || data15 === "program_changed" || data15 === "program_unavailable")
                    ) {
                      const err43 = {
                        instancePath: instancePath + "/profiles/" + i0 + "/reason",
                        schemaPath: "#/properties/profiles/items/oneOf/1/properties/reason/enum",
                        keyword: "enum",
                        params: { allowedValues: schema320.properties.profiles.items.oneOf[1].properties.reason.enum },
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
                } else {
                  const err44 = {
                    instancePath: instancePath + "/profiles/" + i0,
                    schemaPath: "#/properties/profiles/items/oneOf/1/type",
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
                if (props0 !== true) {
                  props0 = true;
                }
              } else {
                const err45 = {
                  instancePath: instancePath + "/profiles/" + i0,
                  schemaPath: "#/properties/profiles/items/discriminator",
                  keyword: "discriminator",
                  params: { error: "mapping", tag: "variant", tagValue: tag0 },
                  message: 'value of tag "variant" must be in oneOf',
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
                instancePath: instancePath + "/profiles/" + i0,
                schemaPath: "#/properties/profiles/items/discriminator",
                keyword: "discriminator",
                params: { error: "tag", tag: "variant", tagValue: tag0 },
                message: 'tag "variant" must be string',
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
              instancePath: instancePath + "/profiles/" + i0,
              schemaPath: "#/properties/profiles/items/type",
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
        }
      } else {
        const err48 = {
          instancePath: instancePath + "/profiles",
          schemaPath: "#/properties/profiles/type",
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
  validate121.errors = vErrors;
  return errors === 0;
}
validate121.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateWorkerStatusRequest = validate122;
const schema330 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:session:WorkerStatusRequest:1",
  title: "WorkerStatusRequest",
  $comment: "lifecycle: draft.",
  description: "Ask the machine named by the settings snapshot about its checked profiles before requesting a slot.",
  type: "object",
  additionalProperties: false,
  required: ["projectId", "hostId"],
  properties: { projectId: { $ref: "urn:factory:common:ProjectId:1" }, hostId: { $ref: "urn:factory:common:Id:1" } },
};
function validate122(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:session:WorkerStatusRequest:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate122.evaluated;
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
    if (data.hostId === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "hostId" },
        message: "must have required property '" + "hostId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "projectId" || key0 === "hostId")) {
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
        if (!pattern4.test(data0)) {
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
    if (data.hostId !== undefined) {
      let data1 = data.hostId;
      if (typeof data1 === "string") {
        if (!pattern4.test(data1)) {
          const err5 = {
            instancePath: instancePath + "/hostId",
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
          instancePath: instancePath + "/hostId",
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
  validate122.errors = vErrors;
  return errors === 0;
}
validate122.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
