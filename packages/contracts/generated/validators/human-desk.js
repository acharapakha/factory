import * as req0__ns from "../../src/formats.ts";

const req0 = req0__ns.default ?? req0__ns;

import * as req1__ns from "ajv/dist/runtime/ucs2length.js";

const req1 = req1__ns.default ?? req1__ns;

import * as req2__ns from "ajv/dist/runtime/equal.js";

const req2 = req2__ns.default ?? req2__ns;
("use strict");
export const validateApprovalRef = validate20;
const schema31 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:human-desk:ApprovalRef:1",
  title: "ApprovalRef",
  $comment:
    "lifecycle: draft. The design names this shape without fields; the owning feature sets the final fields before it moves to published.",
  description:
    "The result of approval.request.v1: the approval, the digest of the scope its response binds, and its state.",
  type: "object",
  additionalProperties: false,
  required: ["approvalId", "scopeDigest", "state"],
  properties: {
    approvalId: { $ref: "urn:factory:common:Id:1" },
    scopeDigest: { $ref: "urn:factory:common:Digest:1", "x-factory-digest": "canonical" },
    state: { type: "string", enum: ["pending", "approved", "denied", "expired", "voided", "consumed"] },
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
const pattern4 = new RegExp("^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$", "u");
const pattern5 = new RegExp("^sha256:[0-9a-f]{64}$", "u");
function validate20(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:human-desk:ApprovalRef:1" */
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
    if (data.approvalId === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "approvalId" },
        message: "must have required property '" + "approvalId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.scopeDigest === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "scopeDigest" },
        message: "must have required property '" + "scopeDigest" + "'",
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
    for (const key0 in data) {
      if (!(key0 === "approvalId" || key0 === "scopeDigest" || key0 === "state")) {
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
    if (data.approvalId !== undefined) {
      let data0 = data.approvalId;
      if (typeof data0 === "string") {
        if (!pattern4.test(data0)) {
          const err4 = {
            instancePath: instancePath + "/approvalId",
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
          instancePath: instancePath + "/approvalId",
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
    if (data.scopeDigest !== undefined) {
      let data1 = data.scopeDigest;
      if (typeof data1 === "string") {
        if (!pattern5.test(data1)) {
          const err6 = {
            instancePath: instancePath + "/scopeDigest",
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
          instancePath: instancePath + "/scopeDigest",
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
    if (data.state !== undefined) {
      let data2 = data.state;
      if (typeof data2 !== "string") {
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
      if (
        !(
          data2 === "pending" ||
          data2 === "approved" ||
          data2 === "denied" ||
          data2 === "expired" ||
          data2 === "voided" ||
          data2 === "consumed"
        )
      ) {
        const err9 = {
          instancePath: instancePath + "/state",
          schemaPath: "#/properties/state/enum",
          keyword: "enum",
          params: { allowedValues: schema31.properties.state.enum },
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
  validate20.errors = vErrors;
  return errors === 0;
}
validate20.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateBindingFacts = validate21;
const schema34 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:human-desk:BindingFacts:1",
  title: "BindingFacts",
  $comment: "lifecycle: draft. The owning feature sets the final fields before it moves to published.",
  description:
    "Non-secret facts about a connector binding supplied by configuration to a SetupGuide to describe instructions and observe the external system. Uses the configuration binding states (missing, unverified, usable, failing) and never carries a secret value.",
  type: "object",
  additionalProperties: false,
  required: ["bindingRef", "connector", "status", "previousValue"],
  properties: {
    bindingRef: { $ref: "urn:factory:common:Id:1" },
    connector: { type: "string", pattern: "^[a-z][a-z0-9-]{0,63}$" },
    status: { type: "string", enum: ["missing", "unverified", "usable", "failing"] },
    valueUpdatedAt: { $ref: "urn:factory:common:Instant:1" },
    previousValue: { type: "string", enum: ["refused", "still_valid", "unknown"] },
    owner: { type: "string", pattern: "^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$" },
    repository: {
      type: "string",
      pattern: "^([A-Za-z0-9][A-Za-z0-9._-]{0,127}|\\.[A-Za-z0-9_-][A-Za-z0-9._-]{0,126}|\\.\\.[A-Za-z0-9._-]{1,126})$",
    },
  },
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
const pattern7 = new RegExp("^[a-z][a-z0-9-]{0,63}$", "u");
const pattern8 = new RegExp("^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$", "u");
const pattern9 = new RegExp("^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$", "u");
const pattern10 = new RegExp(
  "^([A-Za-z0-9][A-Za-z0-9._-]{0,127}|\\.[A-Za-z0-9_-][A-Za-z0-9._-]{0,126}|\\.\\.[A-Za-z0-9._-]{1,126})$",
  "u",
);
const formats0 = req0["date-time"];
function validate21(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:human-desk:BindingFacts:1" */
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
    if (data.bindingRef === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "bindingRef" },
        message: "must have required property '" + "bindingRef" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.connector === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "connector" },
        message: "must have required property '" + "connector" + "'",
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
    if (data.previousValue === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "previousValue" },
        message: "must have required property '" + "previousValue" + "'",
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
          key0 === "bindingRef" ||
          key0 === "connector" ||
          key0 === "status" ||
          key0 === "valueUpdatedAt" ||
          key0 === "previousValue" ||
          key0 === "owner" ||
          key0 === "repository"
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
    if (data.bindingRef !== undefined) {
      let data0 = data.bindingRef;
      if (typeof data0 === "string") {
        if (!pattern4.test(data0)) {
          const err5 = {
            instancePath: instancePath + "/bindingRef",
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
          instancePath: instancePath + "/bindingRef",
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
    if (data.connector !== undefined) {
      let data1 = data.connector;
      if (typeof data1 === "string") {
        if (!pattern7.test(data1)) {
          const err7 = {
            instancePath: instancePath + "/connector",
            schemaPath: "#/properties/connector/pattern",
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
          instancePath: instancePath + "/connector",
          schemaPath: "#/properties/connector/type",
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
    if (data.status !== undefined) {
      let data2 = data.status;
      if (typeof data2 !== "string") {
        const err9 = {
          instancePath: instancePath + "/status",
          schemaPath: "#/properties/status/type",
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
      if (!(data2 === "missing" || data2 === "unverified" || data2 === "usable" || data2 === "failing")) {
        const err10 = {
          instancePath: instancePath + "/status",
          schemaPath: "#/properties/status/enum",
          keyword: "enum",
          params: { allowedValues: schema34.properties.status.enum },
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
    if (data.valueUpdatedAt !== undefined) {
      let data3 = data.valueUpdatedAt;
      if (typeof data3 === "string") {
        if (!pattern8.test(data3)) {
          const err11 = {
            instancePath: instancePath + "/valueUpdatedAt",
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
        if (!formats0(data3)) {
          const err12 = {
            instancePath: instancePath + "/valueUpdatedAt",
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
          instancePath: instancePath + "/valueUpdatedAt",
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
    if (data.previousValue !== undefined) {
      let data4 = data.previousValue;
      if (typeof data4 !== "string") {
        const err14 = {
          instancePath: instancePath + "/previousValue",
          schemaPath: "#/properties/previousValue/type",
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
      if (!(data4 === "refused" || data4 === "still_valid" || data4 === "unknown")) {
        const err15 = {
          instancePath: instancePath + "/previousValue",
          schemaPath: "#/properties/previousValue/enum",
          keyword: "enum",
          params: { allowedValues: schema34.properties.previousValue.enum },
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
    if (data.owner !== undefined) {
      let data5 = data.owner;
      if (typeof data5 === "string") {
        if (!pattern9.test(data5)) {
          const err16 = {
            instancePath: instancePath + "/owner",
            schemaPath: "#/properties/owner/pattern",
            keyword: "pattern",
            params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$" },
            message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$" + '"',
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
          instancePath: instancePath + "/owner",
          schemaPath: "#/properties/owner/type",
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
    if (data.repository !== undefined) {
      let data6 = data.repository;
      if (typeof data6 === "string") {
        if (!pattern10.test(data6)) {
          const err18 = {
            instancePath: instancePath + "/repository",
            schemaPath: "#/properties/repository/pattern",
            keyword: "pattern",
            params: {
              pattern:
                "^([A-Za-z0-9][A-Za-z0-9._-]{0,127}|\\.[A-Za-z0-9_-][A-Za-z0-9._-]{0,126}|\\.\\.[A-Za-z0-9._-]{1,126})$",
            },
            message:
              'must match pattern "' +
              "^([A-Za-z0-9][A-Za-z0-9._-]{0,127}|\\.[A-Za-z0-9_-][A-Za-z0-9._-]{0,126}|\\.\\.[A-Za-z0-9._-]{1,126})$" +
              '"',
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
          instancePath: instancePath + "/repository",
          schemaPath: "#/properties/repository/type",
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
  validate21.errors = vErrors;
  return errors === 0;
}
validate21.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateCheckInQuestionReceipt = validate22;
const schema37 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:human-desk:CheckInQuestionReceipt:1",
  title: "CheckInQuestionReceipt",
  $comment: "lifecycle: draft. The owning feature sets the final fields before it moves to published.",
  description: "The desk's durable receipt for the open or withdraw operation.",
  type: "object",
  additionalProperties: false,
  required: ["receiptRef"],
  properties: { receiptRef: { $ref: "urn:factory:common:Id:1" } },
};
function validate22(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:human-desk:CheckInQuestionReceipt:1" */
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
    if (data.receiptRef === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "receiptRef" },
        message: "must have required property '" + "receiptRef" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "receiptRef")) {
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
    if (data.receiptRef !== undefined) {
      let data0 = data.receiptRef;
      if (typeof data0 === "string") {
        if (!pattern4.test(data0)) {
          const err2 = {
            instancePath: instancePath + "/receiptRef",
            schemaPath: "urn:factory:common:Id:1/pattern",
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
          instancePath: instancePath + "/receiptRef",
          schemaPath: "urn:factory:common:Id:1/type",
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
  validate22.errors = vErrors;
  return errors === 0;
}
validate22.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateCheckInQuestionRequest = validate23;
const schema39 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:human-desk:CheckInQuestionRequest:1",
  title: "CheckInQuestionRequest",
  $comment: "lifecycle: draft. The owning feature sets the final fields before it moves to published.",
  description: "Open or withdraw the owner question for the stored escalation, keyed by item and trigger.",
  type: "object",
  additionalProperties: false,
  required: ["projectId", "itemId", "triggerId", "operation"],
  properties: {
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    itemId: { $ref: "urn:factory:common:ItemId:1" },
    triggerId: { $ref: "urn:factory:common:Id:1" },
    operation: { type: "string", enum: ["open", "withdraw"] },
  },
};
const schema40 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:ProjectId:1",
  title: "ProjectId",
  description:
    "The project an object belongs to (kernel ProjectId). Every project record and every nested reference carries it.",
  type: "string",
  pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$",
  "x-factory-brand": "ProjectId",
};
const schema41 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:ItemId:1",
  title: "ItemId",
  description: "A work item (kernel ItemId).",
  type: "string",
  pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$",
  "x-factory-brand": "ItemId",
};
function validate23(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:human-desk:CheckInQuestionRequest:1" */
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
    if (data.triggerId === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "triggerId" },
        message: "must have required property '" + "triggerId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.operation === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "operation" },
        message: "must have required property '" + "operation" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "projectId" || key0 === "itemId" || key0 === "triggerId" || key0 === "operation")) {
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
    if (data.itemId !== undefined) {
      let data1 = data.itemId;
      if (typeof data1 === "string") {
        if (!pattern4.test(data1)) {
          const err7 = {
            instancePath: instancePath + "/itemId",
            schemaPath: "urn:factory:common:ItemId:1/pattern",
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
          instancePath: instancePath + "/itemId",
          schemaPath: "urn:factory:common:ItemId:1/type",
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
    if (data.triggerId !== undefined) {
      let data2 = data.triggerId;
      if (typeof data2 === "string") {
        if (!pattern4.test(data2)) {
          const err9 = {
            instancePath: instancePath + "/triggerId",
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
          instancePath: instancePath + "/triggerId",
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
    if (data.operation !== undefined) {
      let data3 = data.operation;
      if (typeof data3 !== "string") {
        const err11 = {
          instancePath: instancePath + "/operation",
          schemaPath: "#/properties/operation/type",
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
      if (!(data3 === "open" || data3 === "withdraw")) {
        const err12 = {
          instancePath: instancePath + "/operation",
          schemaPath: "#/properties/operation/enum",
          keyword: "enum",
          params: { allowedValues: schema39.properties.operation.enum },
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
  validate23.errors = vErrors;
  return errors === 0;
}
validate23.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateExternalObservation = validate24;
const schema43 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:human-desk:ExternalObservation:1",
  title: "ExternalObservation",
  $comment: "lifecycle: draft. The owning feature sets the final fields before it moves to published.",
  description:
    "The result of humanDesk.observeStep.v1, the only emitter of external.observed: met (with evidence), unmet (with diagnosis and a digest for deduplicating repeated findings), not_found (with evidence), or unavailable (when the external system could not be checked, which never counts as failure).",
  type: "object",
  discriminator: { propertyName: "variant" },
  oneOf: [
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "stepId", "evidenceRef", "observedAt"],
      properties: {
        variant: { const: "met" },
        stepId: { $ref: "urn:factory:common:Id:1" },
        evidenceRef: { $ref: "urn:factory:common:Id:1" },
        observedAt: { $ref: "urn:factory:common:Instant:1" },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "stepId", "evidenceRef", "diagnosis", "digest", "observedAt"],
      properties: {
        variant: { const: "unmet" },
        stepId: { $ref: "urn:factory:common:Id:1" },
        evidenceRef: { $ref: "urn:factory:common:Id:1" },
        diagnosis: {
          type: "array",
          minItems: 1,
          maxItems: 32,
          items: { $ref: "urn:factory:human-desk:ObservationDiagnosis:1" },
        },
        digest: { $ref: "urn:factory:common:Digest:1" },
        observedAt: { $ref: "urn:factory:common:Instant:1" },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "stepId", "evidenceRef", "observedAt"],
      properties: {
        variant: { const: "not_found" },
        stepId: { $ref: "urn:factory:common:Id:1" },
        evidenceRef: { $ref: "urn:factory:common:Id:1" },
        observedAt: { $ref: "urn:factory:common:Instant:1" },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "stepId", "cause", "observedAt"],
      properties: {
        variant: { const: "unavailable" },
        stepId: { $ref: "urn:factory:common:Id:1" },
        cause: {
          type: "string",
          enum: ["timeout", "upstream_error", "malformed_response", "access_denied", "unsafe_response", "unknown"],
        },
        observedAt: { $ref: "urn:factory:common:Instant:1" },
      },
    },
  ],
};
const schema49 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:human-desk:ObservationDiagnosis:1",
  title: "ObservationDiagnosis",
  $comment: "lifecycle: draft. The owning feature sets the final fields before it moves to published.",
  description:
    "One structured finding from checking an external system for a human step. Carries only a closed diagnosis code and an optional validated identifier; no raw text or upstream message travels in an observation. Trusted human-readable messages are rendered locally from code and target.",
  type: "object",
  additionalProperties: false,
  required: ["code"],
  properties: {
    code: {
      type: "string",
      enum: [
        "missing_binding",
        "binding_unverified",
        "binding_failing",
        "credential_not_updated",
        "previous_value_still_valid",
        "invalid_private_key",
        "app_credentials_invalid",
        "installation_not_found",
        "installation_suspended",
        "missing_permission",
        "excessive_permission",
        "repository_not_accessible",
        "poc_protection_not_enforced",
        "oauth_token_rejected",
        "organization_mismatch",
        "team_not_accessible",
        "health_check_failed",
      ],
    },
    target: { type: "string", pattern: "^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$" },
  },
};
const pattern20 = new RegExp("^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$", "u");
function validate24(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:human-desk:ExternalObservation:1" */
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
    const tag0 = data.variant;
    if (typeof tag0 == "string") {
      if (tag0 === "met") {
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
          if (data.stepId === undefined) {
            const err1 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "stepId" },
              message: "must have required property '" + "stepId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err1];
            } else {
              vErrors.push(err1);
            }
            errors++;
          }
          if (data.evidenceRef === undefined) {
            const err2 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "evidenceRef" },
              message: "must have required property '" + "evidenceRef" + "'",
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
          for (const key0 in data) {
            if (!(key0 === "variant" || key0 === "stepId" || key0 === "evidenceRef" || key0 === "observedAt")) {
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
            if ("met" !== data.variant) {
              const err5 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/0/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "met" },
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
          if (data.stepId !== undefined) {
            let data1 = data.stepId;
            if (typeof data1 === "string") {
              if (!pattern4.test(data1)) {
                const err6 = {
                  instancePath: instancePath + "/stepId",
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
                instancePath: instancePath + "/stepId",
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
          if (data.evidenceRef !== undefined) {
            let data2 = data.evidenceRef;
            if (typeof data2 === "string") {
              if (!pattern4.test(data2)) {
                const err8 = {
                  instancePath: instancePath + "/evidenceRef",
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
                instancePath: instancePath + "/evidenceRef",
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
          if (data.observedAt !== undefined) {
            let data3 = data.observedAt;
            if (typeof data3 === "string") {
              if (!pattern8.test(data3)) {
                const err10 = {
                  instancePath: instancePath + "/observedAt",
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
                  instancePath: instancePath + "/observedAt",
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
                instancePath: instancePath + "/observedAt",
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
      } else if (tag0 === "unmet") {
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
          if (data.stepId === undefined) {
            const err15 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "stepId" },
              message: "must have required property '" + "stepId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err15];
            } else {
              vErrors.push(err15);
            }
            errors++;
          }
          if (data.evidenceRef === undefined) {
            const err16 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "evidenceRef" },
              message: "must have required property '" + "evidenceRef" + "'",
            };
            if (vErrors === null) {
              vErrors = [err16];
            } else {
              vErrors.push(err16);
            }
            errors++;
          }
          if (data.diagnosis === undefined) {
            const err17 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "diagnosis" },
              message: "must have required property '" + "diagnosis" + "'",
            };
            if (vErrors === null) {
              vErrors = [err17];
            } else {
              vErrors.push(err17);
            }
            errors++;
          }
          if (data.digest === undefined) {
            const err18 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "digest" },
              message: "must have required property '" + "digest" + "'",
            };
            if (vErrors === null) {
              vErrors = [err18];
            } else {
              vErrors.push(err18);
            }
            errors++;
          }
          if (data.observedAt === undefined) {
            const err19 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "observedAt" },
              message: "must have required property '" + "observedAt" + "'",
            };
            if (vErrors === null) {
              vErrors = [err19];
            } else {
              vErrors.push(err19);
            }
            errors++;
          }
          for (const key1 in data) {
            if (
              !(
                key1 === "variant" ||
                key1 === "stepId" ||
                key1 === "evidenceRef" ||
                key1 === "diagnosis" ||
                key1 === "digest" ||
                key1 === "observedAt"
              )
            ) {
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
            if ("unmet" !== data.variant) {
              const err21 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/1/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "unmet" },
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
          if (data.stepId !== undefined) {
            let data5 = data.stepId;
            if (typeof data5 === "string") {
              if (!pattern4.test(data5)) {
                const err22 = {
                  instancePath: instancePath + "/stepId",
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
                instancePath: instancePath + "/stepId",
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
          if (data.evidenceRef !== undefined) {
            let data6 = data.evidenceRef;
            if (typeof data6 === "string") {
              if (!pattern4.test(data6)) {
                const err24 = {
                  instancePath: instancePath + "/evidenceRef",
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
                instancePath: instancePath + "/evidenceRef",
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
          if (data.diagnosis !== undefined) {
            let data7 = data.diagnosis;
            if (Array.isArray(data7)) {
              if (data7.length > 32) {
                const err26 = {
                  instancePath: instancePath + "/diagnosis",
                  schemaPath: "#/oneOf/1/properties/diagnosis/maxItems",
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
              if (data7.length < 1) {
                const err27 = {
                  instancePath: instancePath + "/diagnosis",
                  schemaPath: "#/oneOf/1/properties/diagnosis/minItems",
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
              const len0 = data7.length;
              for (let i0 = 0; i0 < len0; i0++) {
                let data8 = data7[i0];
                if (data8 && typeof data8 == "object" && !Array.isArray(data8)) {
                  if (data8.code === undefined) {
                    const err28 = {
                      instancePath: instancePath + "/diagnosis/" + i0,
                      schemaPath: "urn:factory:human-desk:ObservationDiagnosis:1/required",
                      keyword: "required",
                      params: { missingProperty: "code" },
                      message: "must have required property '" + "code" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err28];
                    } else {
                      vErrors.push(err28);
                    }
                    errors++;
                  }
                  for (const key2 in data8) {
                    if (!(key2 === "code" || key2 === "target")) {
                      const err29 = {
                        instancePath: instancePath + "/diagnosis/" + i0,
                        schemaPath: "urn:factory:human-desk:ObservationDiagnosis:1/additionalProperties",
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
                  if (data8.code !== undefined) {
                    let data9 = data8.code;
                    if (typeof data9 !== "string") {
                      const err30 = {
                        instancePath: instancePath + "/diagnosis/" + i0 + "/code",
                        schemaPath: "urn:factory:human-desk:ObservationDiagnosis:1/properties/code/type",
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
                        data9 === "missing_binding" ||
                        data9 === "binding_unverified" ||
                        data9 === "binding_failing" ||
                        data9 === "credential_not_updated" ||
                        data9 === "previous_value_still_valid" ||
                        data9 === "invalid_private_key" ||
                        data9 === "app_credentials_invalid" ||
                        data9 === "installation_not_found" ||
                        data9 === "installation_suspended" ||
                        data9 === "missing_permission" ||
                        data9 === "excessive_permission" ||
                        data9 === "repository_not_accessible" ||
                        data9 === "poc_protection_not_enforced" ||
                        data9 === "oauth_token_rejected" ||
                        data9 === "organization_mismatch" ||
                        data9 === "team_not_accessible" ||
                        data9 === "health_check_failed"
                      )
                    ) {
                      const err31 = {
                        instancePath: instancePath + "/diagnosis/" + i0 + "/code",
                        schemaPath: "urn:factory:human-desk:ObservationDiagnosis:1/properties/code/enum",
                        keyword: "enum",
                        params: { allowedValues: schema49.properties.code.enum },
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
                  if (data8.target !== undefined) {
                    let data10 = data8.target;
                    if (typeof data10 === "string") {
                      if (!pattern20.test(data10)) {
                        const err32 = {
                          instancePath: instancePath + "/diagnosis/" + i0 + "/target",
                          schemaPath: "urn:factory:human-desk:ObservationDiagnosis:1/properties/target/pattern",
                          keyword: "pattern",
                          params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$" },
                          message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$" + '"',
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
                        instancePath: instancePath + "/diagnosis/" + i0 + "/target",
                        schemaPath: "urn:factory:human-desk:ObservationDiagnosis:1/properties/target/type",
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
                    instancePath: instancePath + "/diagnosis/" + i0,
                    schemaPath: "urn:factory:human-desk:ObservationDiagnosis:1/type",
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
                instancePath: instancePath + "/diagnosis",
                schemaPath: "#/oneOf/1/properties/diagnosis/type",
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
          if (data.digest !== undefined) {
            let data11 = data.digest;
            if (typeof data11 === "string") {
              if (!pattern5.test(data11)) {
                const err36 = {
                  instancePath: instancePath + "/digest",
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
                instancePath: instancePath + "/digest",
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
          if (data.observedAt !== undefined) {
            let data12 = data.observedAt;
            if (typeof data12 === "string") {
              if (!pattern8.test(data12)) {
                const err38 = {
                  instancePath: instancePath + "/observedAt",
                  schemaPath: "urn:factory:common:Instant:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" },
                  message: 'must match pattern "' + "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err38];
                } else {
                  vErrors.push(err38);
                }
                errors++;
              }
              if (!formats0(data12)) {
                const err39 = {
                  instancePath: instancePath + "/observedAt",
                  schemaPath: "urn:factory:common:Instant:1/format",
                  keyword: "format",
                  params: { format: "date-time" },
                  message: 'must match format "' + "date-time" + '"',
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
                instancePath: instancePath + "/observedAt",
                schemaPath: "urn:factory:common:Instant:1/type",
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
            instancePath,
            schemaPath: "#/oneOf/1/type",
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
        if (props0 !== true) {
          props0 = true;
        }
      } else if (tag0 === "not_found") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.variant === undefined) {
            const err42 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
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
          if (data.stepId === undefined) {
            const err43 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
              keyword: "required",
              params: { missingProperty: "stepId" },
              message: "must have required property '" + "stepId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err43];
            } else {
              vErrors.push(err43);
            }
            errors++;
          }
          if (data.evidenceRef === undefined) {
            const err44 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
              keyword: "required",
              params: { missingProperty: "evidenceRef" },
              message: "must have required property '" + "evidenceRef" + "'",
            };
            if (vErrors === null) {
              vErrors = [err44];
            } else {
              vErrors.push(err44);
            }
            errors++;
          }
          if (data.observedAt === undefined) {
            const err45 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
              keyword: "required",
              params: { missingProperty: "observedAt" },
              message: "must have required property '" + "observedAt" + "'",
            };
            if (vErrors === null) {
              vErrors = [err45];
            } else {
              vErrors.push(err45);
            }
            errors++;
          }
          for (const key3 in data) {
            if (!(key3 === "variant" || key3 === "stepId" || key3 === "evidenceRef" || key3 === "observedAt")) {
              const err46 = {
                instancePath,
                schemaPath: "#/oneOf/2/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key3 },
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
          if (data.variant !== undefined) {
            if ("not_found" !== data.variant) {
              const err47 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/2/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "not_found" },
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
          if (data.stepId !== undefined) {
            let data14 = data.stepId;
            if (typeof data14 === "string") {
              if (!pattern4.test(data14)) {
                const err48 = {
                  instancePath: instancePath + "/stepId",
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
                instancePath: instancePath + "/stepId",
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
          if (data.evidenceRef !== undefined) {
            let data15 = data.evidenceRef;
            if (typeof data15 === "string") {
              if (!pattern4.test(data15)) {
                const err50 = {
                  instancePath: instancePath + "/evidenceRef",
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
                instancePath: instancePath + "/evidenceRef",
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
          if (data.observedAt !== undefined) {
            let data16 = data.observedAt;
            if (typeof data16 === "string") {
              if (!pattern8.test(data16)) {
                const err52 = {
                  instancePath: instancePath + "/observedAt",
                  schemaPath: "urn:factory:common:Instant:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" },
                  message: 'must match pattern "' + "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err52];
                } else {
                  vErrors.push(err52);
                }
                errors++;
              }
              if (!formats0(data16)) {
                const err53 = {
                  instancePath: instancePath + "/observedAt",
                  schemaPath: "urn:factory:common:Instant:1/format",
                  keyword: "format",
                  params: { format: "date-time" },
                  message: 'must match format "' + "date-time" + '"',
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
                instancePath: instancePath + "/observedAt",
                schemaPath: "urn:factory:common:Instant:1/type",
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
        } else {
          const err55 = {
            instancePath,
            schemaPath: "#/oneOf/2/type",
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
        if (props0 !== true) {
          props0 = true;
        }
      } else if (tag0 === "unavailable") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.variant === undefined) {
            const err56 = {
              instancePath,
              schemaPath: "#/oneOf/3/required",
              keyword: "required",
              params: { missingProperty: "variant" },
              message: "must have required property '" + "variant" + "'",
            };
            if (vErrors === null) {
              vErrors = [err56];
            } else {
              vErrors.push(err56);
            }
            errors++;
          }
          if (data.stepId === undefined) {
            const err57 = {
              instancePath,
              schemaPath: "#/oneOf/3/required",
              keyword: "required",
              params: { missingProperty: "stepId" },
              message: "must have required property '" + "stepId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err57];
            } else {
              vErrors.push(err57);
            }
            errors++;
          }
          if (data.cause === undefined) {
            const err58 = {
              instancePath,
              schemaPath: "#/oneOf/3/required",
              keyword: "required",
              params: { missingProperty: "cause" },
              message: "must have required property '" + "cause" + "'",
            };
            if (vErrors === null) {
              vErrors = [err58];
            } else {
              vErrors.push(err58);
            }
            errors++;
          }
          if (data.observedAt === undefined) {
            const err59 = {
              instancePath,
              schemaPath: "#/oneOf/3/required",
              keyword: "required",
              params: { missingProperty: "observedAt" },
              message: "must have required property '" + "observedAt" + "'",
            };
            if (vErrors === null) {
              vErrors = [err59];
            } else {
              vErrors.push(err59);
            }
            errors++;
          }
          for (const key4 in data) {
            if (!(key4 === "variant" || key4 === "stepId" || key4 === "cause" || key4 === "observedAt")) {
              const err60 = {
                instancePath,
                schemaPath: "#/oneOf/3/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key4 },
                message: "must NOT have additional properties",
              };
              if (vErrors === null) {
                vErrors = [err60];
              } else {
                vErrors.push(err60);
              }
              errors++;
            }
          }
          if (data.variant !== undefined) {
            if ("unavailable" !== data.variant) {
              const err61 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/3/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "unavailable" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err61];
              } else {
                vErrors.push(err61);
              }
              errors++;
            }
          }
          if (data.stepId !== undefined) {
            let data18 = data.stepId;
            if (typeof data18 === "string") {
              if (!pattern4.test(data18)) {
                const err62 = {
                  instancePath: instancePath + "/stepId",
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
                instancePath: instancePath + "/stepId",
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
          if (data.cause !== undefined) {
            let data19 = data.cause;
            if (typeof data19 !== "string") {
              const err64 = {
                instancePath: instancePath + "/cause",
                schemaPath: "#/oneOf/3/properties/cause/type",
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
            if (
              !(
                data19 === "timeout" ||
                data19 === "upstream_error" ||
                data19 === "malformed_response" ||
                data19 === "access_denied" ||
                data19 === "unsafe_response" ||
                data19 === "unknown"
              )
            ) {
              const err65 = {
                instancePath: instancePath + "/cause",
                schemaPath: "#/oneOf/3/properties/cause/enum",
                keyword: "enum",
                params: { allowedValues: schema43.oneOf[3].properties.cause.enum },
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
          if (data.observedAt !== undefined) {
            let data20 = data.observedAt;
            if (typeof data20 === "string") {
              if (!pattern8.test(data20)) {
                const err66 = {
                  instancePath: instancePath + "/observedAt",
                  schemaPath: "urn:factory:common:Instant:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" },
                  message: 'must match pattern "' + "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err66];
                } else {
                  vErrors.push(err66);
                }
                errors++;
              }
              if (!formats0(data20)) {
                const err67 = {
                  instancePath: instancePath + "/observedAt",
                  schemaPath: "urn:factory:common:Instant:1/format",
                  keyword: "format",
                  params: { format: "date-time" },
                  message: 'must match format "' + "date-time" + '"',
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
                instancePath: instancePath + "/observedAt",
                schemaPath: "urn:factory:common:Instant:1/type",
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
            schemaPath: "#/oneOf/3/type",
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
        if (props0 !== true) {
          props0 = true;
        }
      } else {
        const err70 = {
          instancePath,
          schemaPath: "#/discriminator",
          keyword: "discriminator",
          params: { error: "mapping", tag: "variant", tagValue: tag0 },
          message: 'value of tag "variant" must be in oneOf',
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
        instancePath,
        schemaPath: "#/discriminator",
        keyword: "discriminator",
        params: { error: "tag", tag: "variant", tagValue: tag0 },
        message: 'tag "variant" must be string',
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
      instancePath,
      schemaPath: "#/type",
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
  validate24.errors = vErrors;
  evaluated0.props = props0;
  return errors === 0;
}
validate24.evaluated = { dynamicProps: true, dynamicItems: false };
export const validateHumanReportRef = validate25;
const schema57 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:human-desk:HumanReportRef:1",
  title: "HumanReportRef",
  $comment: "lifecycle: draft. The owning feature sets the final fields before it moves to published.",
  description:
    "For an open step the route signals humanDesk.reportReceived.v1 with the committed publication keys. The workflow calls messaging.publishOwner.v1 for each report it judges, including report_while_checking. All retries use the same keys so the report is posted exactly once. Check the scoped command receipt and stored intent before publication. The outcome is a claim and cannot serve as verification evidence.",
  type: "object",
  additionalProperties: false,
  required: ["projectId", "stepId", "reportId", "outcome", "commandKey", "intentRef", "messageId"],
  properties: {
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    stepId: { $ref: "urn:factory:common:Id:1" },
    reportId: { $ref: "urn:factory:common:Id:1" },
    outcome: { type: "string", enum: ["done", "failed", "unsure"] },
    commandKey: { type: "string", format: "uuid" },
    intentRef: { $ref: "urn:factory:common:Id:1" },
    messageId: { $ref: "urn:factory:common:Id:1" },
  },
};
const formats10 = req0.uuid;
function validate25(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:human-desk:HumanReportRef:1" */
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
    if (data.stepId === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "stepId" },
        message: "must have required property '" + "stepId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.reportId === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "reportId" },
        message: "must have required property '" + "reportId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.outcome === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "outcome" },
        message: "must have required property '" + "outcome" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.commandKey === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "commandKey" },
        message: "must have required property '" + "commandKey" + "'",
      };
      if (vErrors === null) {
        vErrors = [err4];
      } else {
        vErrors.push(err4);
      }
      errors++;
    }
    if (data.intentRef === undefined) {
      const err5 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "intentRef" },
        message: "must have required property '" + "intentRef" + "'",
      };
      if (vErrors === null) {
        vErrors = [err5];
      } else {
        vErrors.push(err5);
      }
      errors++;
    }
    if (data.messageId === undefined) {
      const err6 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "messageId" },
        message: "must have required property '" + "messageId" + "'",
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
          key0 === "stepId" ||
          key0 === "reportId" ||
          key0 === "outcome" ||
          key0 === "commandKey" ||
          key0 === "intentRef" ||
          key0 === "messageId"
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
    if (data.stepId !== undefined) {
      let data1 = data.stepId;
      if (typeof data1 === "string") {
        if (!pattern4.test(data1)) {
          const err10 = {
            instancePath: instancePath + "/stepId",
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
          instancePath: instancePath + "/stepId",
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
    if (data.reportId !== undefined) {
      let data2 = data.reportId;
      if (typeof data2 === "string") {
        if (!pattern4.test(data2)) {
          const err12 = {
            instancePath: instancePath + "/reportId",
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
          instancePath: instancePath + "/reportId",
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
      let data3 = data.outcome;
      if (typeof data3 !== "string") {
        const err14 = {
          instancePath: instancePath + "/outcome",
          schemaPath: "#/properties/outcome/type",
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
      if (!(data3 === "done" || data3 === "failed" || data3 === "unsure")) {
        const err15 = {
          instancePath: instancePath + "/outcome",
          schemaPath: "#/properties/outcome/enum",
          keyword: "enum",
          params: { allowedValues: schema57.properties.outcome.enum },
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
    if (data.commandKey !== undefined) {
      let data4 = data.commandKey;
      if (typeof data4 === "string") {
        if (!formats10(data4)) {
          const err16 = {
            instancePath: instancePath + "/commandKey",
            schemaPath: "#/properties/commandKey/format",
            keyword: "format",
            params: { format: "uuid" },
            message: 'must match format "' + "uuid" + '"',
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
          instancePath: instancePath + "/commandKey",
          schemaPath: "#/properties/commandKey/type",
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
    if (data.intentRef !== undefined) {
      let data5 = data.intentRef;
      if (typeof data5 === "string") {
        if (!pattern4.test(data5)) {
          const err18 = {
            instancePath: instancePath + "/intentRef",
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
          instancePath: instancePath + "/intentRef",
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
    if (data.messageId !== undefined) {
      let data6 = data.messageId;
      if (typeof data6 === "string") {
        if (!pattern4.test(data6)) {
          const err20 = {
            instancePath: instancePath + "/messageId",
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
          instancePath: instancePath + "/messageId",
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
  validate25.errors = vErrors;
  return errors === 0;
}
validate25.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateHumanReportRequest = validate26;
const schema63 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:human-desk:HumanReportRequest:1",
  title: "HumanReportRequest",
  $comment: "lifecycle: draft. The owning feature sets the final fields before it moves to published.",
  description:
    "The project and step come from the request path. The route checks the authenticated principal against the stored assignee even after closure. Under the step row lock shared with recordStep, the route commits the report and its publication intent together. Every report is posted exactly once. For an open step the route signals reportReceived and the workflow posts each report it judges. For a report arriving after close the route stores late_report evidence and enqueues the post in its own transaction without signalling the workflow. Repeating the scoped command returns the original receipt.",
  type: "object",
  additionalProperties: false,
  required: ["commandId", "outcome", "text"],
  properties: {
    commandId: { $ref: "urn:factory:common:CommandId:1" },
    outcome: { type: "string", enum: ["done", "failed", "unsure"] },
    text: { type: "string", minLength: 1, maxLength: 8192 },
    output: { type: "string", minLength: 1, maxLength: 65536 },
  },
};
const schema64 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:CommandId:1",
  title: "CommandId",
  description: "A command's identity (kernel CommandId).",
  type: "string",
  pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$",
  "x-factory-brand": "CommandId",
};
const func1 = req1.default;
function validate26(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:human-desk:HumanReportRequest:1" */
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
    if (data.commandId === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "commandId" },
        message: "must have required property '" + "commandId" + "'",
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
    if (data.text === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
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
    for (const key0 in data) {
      if (!(key0 === "commandId" || key0 === "outcome" || key0 === "text" || key0 === "output")) {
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
    if (data.commandId !== undefined) {
      let data0 = data.commandId;
      if (typeof data0 === "string") {
        if (!pattern4.test(data0)) {
          const err4 = {
            instancePath: instancePath + "/commandId",
            schemaPath: "urn:factory:common:CommandId:1/pattern",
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
          instancePath: instancePath + "/commandId",
          schemaPath: "urn:factory:common:CommandId:1/type",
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
    if (data.outcome !== undefined) {
      let data1 = data.outcome;
      if (typeof data1 !== "string") {
        const err6 = {
          instancePath: instancePath + "/outcome",
          schemaPath: "#/properties/outcome/type",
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
      if (!(data1 === "done" || data1 === "failed" || data1 === "unsure")) {
        const err7 = {
          instancePath: instancePath + "/outcome",
          schemaPath: "#/properties/outcome/enum",
          keyword: "enum",
          params: { allowedValues: schema63.properties.outcome.enum },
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
    if (data.text !== undefined) {
      let data2 = data.text;
      if (typeof data2 === "string") {
        if (func1(data2) > 8192) {
          const err8 = {
            instancePath: instancePath + "/text",
            schemaPath: "#/properties/text/maxLength",
            keyword: "maxLength",
            params: { limit: 8192 },
            message: "must NOT have more than 8192 characters",
          };
          if (vErrors === null) {
            vErrors = [err8];
          } else {
            vErrors.push(err8);
          }
          errors++;
        }
        if (func1(data2) < 1) {
          const err9 = {
            instancePath: instancePath + "/text",
            schemaPath: "#/properties/text/minLength",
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
          instancePath: instancePath + "/text",
          schemaPath: "#/properties/text/type",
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
    if (data.output !== undefined) {
      let data3 = data.output;
      if (typeof data3 === "string") {
        if (func1(data3) > 65536) {
          const err11 = {
            instancePath: instancePath + "/output",
            schemaPath: "#/properties/output/maxLength",
            keyword: "maxLength",
            params: { limit: 65536 },
            message: "must NOT have more than 65536 characters",
          };
          if (vErrors === null) {
            vErrors = [err11];
          } else {
            vErrors.push(err11);
          }
          errors++;
        }
        if (func1(data3) < 1) {
          const err12 = {
            instancePath: instancePath + "/output",
            schemaPath: "#/properties/output/minLength",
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
          instancePath: instancePath + "/output",
          schemaPath: "#/properties/output/type",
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
  validate26.errors = vErrors;
  return errors === 0;
}
validate26.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateHumanStepCancelRequest = validate27;
const schema65 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:human-desk:HumanStepCancelRequest:1",
  title: "HumanStepCancelRequest",
  $comment: "lifecycle: draft. The owning feature sets the final fields before it moves to published.",
  description:
    "Request body for POST /v1/projects/{projectId}/human-steps/{id}/cancel: the owner's reason for declining a human step and a scoped commandId.",
  type: "object",
  additionalProperties: false,
  required: ["commandId", "reason"],
  properties: {
    commandId: { $ref: "urn:factory:common:CommandId:1" },
    reason: { type: "string", minLength: 1, maxLength: 500 },
  },
};
function validate27(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:human-desk:HumanStepCancelRequest:1" */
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
    if (data.commandId === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "commandId" },
        message: "must have required property '" + "commandId" + "'",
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
      if (!(key0 === "commandId" || key0 === "reason")) {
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
    if (data.commandId !== undefined) {
      let data0 = data.commandId;
      if (typeof data0 === "string") {
        if (!pattern4.test(data0)) {
          const err3 = {
            instancePath: instancePath + "/commandId",
            schemaPath: "urn:factory:common:CommandId:1/pattern",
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
          instancePath: instancePath + "/commandId",
          schemaPath: "urn:factory:common:CommandId:1/type",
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
      if (typeof data1 === "string") {
        if (func1(data1) > 500) {
          const err5 = {
            instancePath: instancePath + "/reason",
            schemaPath: "#/properties/reason/maxLength",
            keyword: "maxLength",
            params: { limit: 500 },
            message: "must NOT have more than 500 characters",
          };
          if (vErrors === null) {
            vErrors = [err5];
          } else {
            vErrors.push(err5);
          }
          errors++;
        }
        if (func1(data1) < 1) {
          const err6 = {
            instancePath: instancePath + "/reason",
            schemaPath: "#/properties/reason/minLength",
            keyword: "minLength",
            params: { limit: 1 },
            message: "must NOT have fewer than 1 characters",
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
          instancePath: instancePath + "/reason",
          schemaPath: "#/properties/reason/type",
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
  validate27.errors = vErrors;
  return errors === 0;
}
validate27.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateHumanStepCancelledSignal = validate28;
const schema67 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:human-desk:HumanStepCancelledSignal:1",
  title: "HumanStepCancelledSignal",
  $comment: "lifecycle: draft. The owning feature sets the final fields before it moves to published.",
  description:
    "The authenticated dispatcher signals a stored owner decline. Only withdrawal of the last waiter can lead to item cancellation.",
  type: "object",
  additionalProperties: false,
  required: ["projectId", "stepId", "reason"],
  properties: {
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    stepId: { $ref: "urn:factory:common:Id:1" },
    reason: { const: "owner_cancelled" },
  },
};
function validate28(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:human-desk:HumanStepCancelledSignal:1" */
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
    if (data.stepId === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "stepId" },
        message: "must have required property '" + "stepId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.reason === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "reason" },
        message: "must have required property '" + "reason" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "projectId" || key0 === "stepId" || key0 === "reason")) {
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
    if (data.stepId !== undefined) {
      let data1 = data.stepId;
      if (typeof data1 === "string") {
        if (!pattern4.test(data1)) {
          const err6 = {
            instancePath: instancePath + "/stepId",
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
          instancePath: instancePath + "/stepId",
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
    if (data.reason !== undefined) {
      if ("owner_cancelled" !== data.reason) {
        const err8 = {
          instancePath: instancePath + "/reason",
          schemaPath: "#/properties/reason/const",
          keyword: "const",
          params: { allowedValue: "owner_cancelled" },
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
  validate28.errors = vErrors;
  return errors === 0;
}
validate28.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateHumanStepClosedSignal = validate29;
const schema70 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:human-desk:HumanStepClosedSignal:1",
  title: "HumanStepClosedSignal",
  $comment: "lifecycle: draft. The owning feature sets the final fields before it moves to published.",
  description:
    "The dispatcher delivers the committed outcome once per (outcome.stepId, assignmentId) in the project. A withdrawn assignment already has its ending and receives no closing signal.",
  type: "object",
  additionalProperties: false,
  required: ["projectId", "assignmentId", "outcome"],
  properties: {
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    assignmentId: { $ref: "urn:factory:common:AssignmentId:1" },
    outcome: { $ref: "urn:factory:human-desk:VerifiedHumanOutcome:1" },
  },
};
const schema72 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:AssignmentId:1",
  title: "AssignmentId",
  description: "An assignment of a work item to an agent (kernel AssignmentId).",
  type: "string",
  pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$",
  "x-factory-brand": "AssignmentId",
};
const schema73 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:human-desk:VerifiedHumanOutcome:1",
  title: "VerifiedHumanOutcome",
  $comment: "lifecycle: draft. The owning feature sets the final fields before it moves to published.",
  description:
    "The result of humanDesk.HumanStepWorkflow.v1: done, carrying the inline met observation reference and sequence/count pointers to the stored observation and report history so long waits never hit array caps; or cancelled. Shape validation and rule human-step-verified check shape-local invariants only and cannot look up what is stored: humanDesk.recordStep.v1 must resolve the observation reference against stored observations of the same project and step and refuse with UNVERIFIED_CLOSING_EVIDENCE when it is missing or refers to a report. A reported failure never ends a step.",
  type: "object",
  discriminator: { propertyName: "variant" },
  oneOf: [
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "stepId", "verificationEvidenceRef", "observationHistory", "reportHistory"],
      properties: {
        variant: { const: "done" },
        stepId: { $ref: "urn:factory:common:Id:1" },
        verificationEvidenceRef: { $ref: "urn:factory:human-desk:StepObservationRef:1" },
        observationHistory: {
          type: "object",
          additionalProperties: false,
          required: ["lastSeq", "count"],
          properties: {
            lastSeq: { type: "integer", minimum: 1, maximum: 9007199254740991 },
            count: { type: "integer", minimum: 1, maximum: 9007199254740991 },
          },
        },
        reportHistory: {
          type: "object",
          additionalProperties: false,
          required: ["lastSeq", "count"],
          properties: {
            lastSeq: { type: "integer", minimum: 0, maximum: 9007199254740991 },
            count: { type: "integer", minimum: 0, maximum: 9007199254740991 },
          },
        },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "stepId", "reason"],
      properties: {
        variant: { const: "cancelled" },
        stepId: { $ref: "urn:factory:common:Id:1" },
        reason: { type: "string", enum: ["item_cancelled", "owner_cancelled"] },
      },
    },
  ],
};
const schema75 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:human-desk:StepObservationRef:1",
  title: "StepObservationRef",
  $comment: "lifecycle: draft. The owning feature sets the final fields before it moves to published.",
  description:
    'Reference to a stored external-system observation for a human step, carrying its step identity, observation evidence ID, outcome and observation time. Only a stored "met" observation belonging to the step may close it as done. A human report cannot verify completion.',
  type: "object",
  additionalProperties: false,
  required: ["kind", "stepId", "evidenceRef", "result", "observedAt"],
  properties: {
    kind: { const: "observation" },
    stepId: { $ref: "urn:factory:common:Id:1" },
    evidenceRef: { $ref: "urn:factory:common:Id:1" },
    result: { type: "string", enum: ["met", "unmet", "not_found"] },
    observedAt: { $ref: "urn:factory:common:Instant:1" },
  },
};
function validate31(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:human-desk:StepObservationRef:1" */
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
    if (data.stepId === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "stepId" },
        message: "must have required property '" + "stepId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.evidenceRef === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "evidenceRef" },
        message: "must have required property '" + "evidenceRef" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.result === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "result" },
        message: "must have required property '" + "result" + "'",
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
    for (const key0 in data) {
      if (
        !(key0 === "kind" || key0 === "stepId" || key0 === "evidenceRef" || key0 === "result" || key0 === "observedAt")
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
    if (data.kind !== undefined) {
      if ("observation" !== data.kind) {
        const err6 = {
          instancePath: instancePath + "/kind",
          schemaPath: "#/properties/kind/const",
          keyword: "const",
          params: { allowedValue: "observation" },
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
    if (data.stepId !== undefined) {
      let data1 = data.stepId;
      if (typeof data1 === "string") {
        if (!pattern4.test(data1)) {
          const err7 = {
            instancePath: instancePath + "/stepId",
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
          instancePath: instancePath + "/stepId",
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
    if (data.evidenceRef !== undefined) {
      let data2 = data.evidenceRef;
      if (typeof data2 === "string") {
        if (!pattern4.test(data2)) {
          const err9 = {
            instancePath: instancePath + "/evidenceRef",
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
          instancePath: instancePath + "/evidenceRef",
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
    if (data.result !== undefined) {
      let data3 = data.result;
      if (typeof data3 !== "string") {
        const err11 = {
          instancePath: instancePath + "/result",
          schemaPath: "#/properties/result/type",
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
      if (!(data3 === "met" || data3 === "unmet" || data3 === "not_found")) {
        const err12 = {
          instancePath: instancePath + "/result",
          schemaPath: "#/properties/result/enum",
          keyword: "enum",
          params: { allowedValues: schema75.properties.result.enum },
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
    if (data.observedAt !== undefined) {
      let data4 = data.observedAt;
      if (typeof data4 === "string") {
        if (!pattern8.test(data4)) {
          const err13 = {
            instancePath: instancePath + "/observedAt",
            schemaPath: "urn:factory:common:Instant:1/pattern",
            keyword: "pattern",
            params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" },
            message: 'must match pattern "' + "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err13];
          } else {
            vErrors.push(err13);
          }
          errors++;
        }
        if (!formats0(data4)) {
          const err14 = {
            instancePath: instancePath + "/observedAt",
            schemaPath: "urn:factory:common:Instant:1/format",
            keyword: "format",
            params: { format: "date-time" },
            message: 'must match format "' + "date-time" + '"',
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
          instancePath: instancePath + "/observedAt",
          schemaPath: "urn:factory:common:Instant:1/type",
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
function validate30(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:human-desk:VerifiedHumanOutcome:1" */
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
    const tag0 = data.variant;
    if (typeof tag0 == "string") {
      if (tag0 === "done") {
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
          if (data.stepId === undefined) {
            const err1 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "stepId" },
              message: "must have required property '" + "stepId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err1];
            } else {
              vErrors.push(err1);
            }
            errors++;
          }
          if (data.verificationEvidenceRef === undefined) {
            const err2 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "verificationEvidenceRef" },
              message: "must have required property '" + "verificationEvidenceRef" + "'",
            };
            if (vErrors === null) {
              vErrors = [err2];
            } else {
              vErrors.push(err2);
            }
            errors++;
          }
          if (data.observationHistory === undefined) {
            const err3 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "observationHistory" },
              message: "must have required property '" + "observationHistory" + "'",
            };
            if (vErrors === null) {
              vErrors = [err3];
            } else {
              vErrors.push(err3);
            }
            errors++;
          }
          if (data.reportHistory === undefined) {
            const err4 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "reportHistory" },
              message: "must have required property '" + "reportHistory" + "'",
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
                key0 === "stepId" ||
                key0 === "verificationEvidenceRef" ||
                key0 === "observationHistory" ||
                key0 === "reportHistory"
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
            if ("done" !== data.variant) {
              const err6 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/0/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "done" },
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
          if (data.stepId !== undefined) {
            let data1 = data.stepId;
            if (typeof data1 === "string") {
              if (!pattern4.test(data1)) {
                const err7 = {
                  instancePath: instancePath + "/stepId",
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
                instancePath: instancePath + "/stepId",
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
          if (data.verificationEvidenceRef !== undefined) {
            if (
              !validate31(data.verificationEvidenceRef, {
                instancePath: instancePath + "/verificationEvidenceRef",
                parentData: data,
                parentDataProperty: "verificationEvidenceRef",
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate31.errors : vErrors.concat(validate31.errors);
              errors = vErrors.length;
            }
          }
          if (data.observationHistory !== undefined) {
            let data3 = data.observationHistory;
            if (data3 && typeof data3 == "object" && !Array.isArray(data3)) {
              if (data3.lastSeq === undefined) {
                const err9 = {
                  instancePath: instancePath + "/observationHistory",
                  schemaPath: "#/oneOf/0/properties/observationHistory/required",
                  keyword: "required",
                  params: { missingProperty: "lastSeq" },
                  message: "must have required property '" + "lastSeq" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err9];
                } else {
                  vErrors.push(err9);
                }
                errors++;
              }
              if (data3.count === undefined) {
                const err10 = {
                  instancePath: instancePath + "/observationHistory",
                  schemaPath: "#/oneOf/0/properties/observationHistory/required",
                  keyword: "required",
                  params: { missingProperty: "count" },
                  message: "must have required property '" + "count" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err10];
                } else {
                  vErrors.push(err10);
                }
                errors++;
              }
              for (const key1 in data3) {
                if (!(key1 === "lastSeq" || key1 === "count")) {
                  const err11 = {
                    instancePath: instancePath + "/observationHistory",
                    schemaPath: "#/oneOf/0/properties/observationHistory/additionalProperties",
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
              if (data3.lastSeq !== undefined) {
                let data4 = data3.lastSeq;
                if (!(typeof data4 == "number" && !(data4 % 1) && !isNaN(data4) && isFinite(data4))) {
                  const err12 = {
                    instancePath: instancePath + "/observationHistory/lastSeq",
                    schemaPath: "#/oneOf/0/properties/observationHistory/properties/lastSeq/type",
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
                if (typeof data4 == "number" && isFinite(data4)) {
                  if (data4 > 9007199254740991 || isNaN(data4)) {
                    const err13 = {
                      instancePath: instancePath + "/observationHistory/lastSeq",
                      schemaPath: "#/oneOf/0/properties/observationHistory/properties/lastSeq/maximum",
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
                  if (data4 < 1 || isNaN(data4)) {
                    const err14 = {
                      instancePath: instancePath + "/observationHistory/lastSeq",
                      schemaPath: "#/oneOf/0/properties/observationHistory/properties/lastSeq/minimum",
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
              if (data3.count !== undefined) {
                let data5 = data3.count;
                if (!(typeof data5 == "number" && !(data5 % 1) && !isNaN(data5) && isFinite(data5))) {
                  const err15 = {
                    instancePath: instancePath + "/observationHistory/count",
                    schemaPath: "#/oneOf/0/properties/observationHistory/properties/count/type",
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
                if (typeof data5 == "number" && isFinite(data5)) {
                  if (data5 > 9007199254740991 || isNaN(data5)) {
                    const err16 = {
                      instancePath: instancePath + "/observationHistory/count",
                      schemaPath: "#/oneOf/0/properties/observationHistory/properties/count/maximum",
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
                  if (data5 < 1 || isNaN(data5)) {
                    const err17 = {
                      instancePath: instancePath + "/observationHistory/count",
                      schemaPath: "#/oneOf/0/properties/observationHistory/properties/count/minimum",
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
            } else {
              const err18 = {
                instancePath: instancePath + "/observationHistory",
                schemaPath: "#/oneOf/0/properties/observationHistory/type",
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
          }
          if (data.reportHistory !== undefined) {
            let data6 = data.reportHistory;
            if (data6 && typeof data6 == "object" && !Array.isArray(data6)) {
              if (data6.lastSeq === undefined) {
                const err19 = {
                  instancePath: instancePath + "/reportHistory",
                  schemaPath: "#/oneOf/0/properties/reportHistory/required",
                  keyword: "required",
                  params: { missingProperty: "lastSeq" },
                  message: "must have required property '" + "lastSeq" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err19];
                } else {
                  vErrors.push(err19);
                }
                errors++;
              }
              if (data6.count === undefined) {
                const err20 = {
                  instancePath: instancePath + "/reportHistory",
                  schemaPath: "#/oneOf/0/properties/reportHistory/required",
                  keyword: "required",
                  params: { missingProperty: "count" },
                  message: "must have required property '" + "count" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err20];
                } else {
                  vErrors.push(err20);
                }
                errors++;
              }
              for (const key2 in data6) {
                if (!(key2 === "lastSeq" || key2 === "count")) {
                  const err21 = {
                    instancePath: instancePath + "/reportHistory",
                    schemaPath: "#/oneOf/0/properties/reportHistory/additionalProperties",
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
              if (data6.lastSeq !== undefined) {
                let data7 = data6.lastSeq;
                if (!(typeof data7 == "number" && !(data7 % 1) && !isNaN(data7) && isFinite(data7))) {
                  const err22 = {
                    instancePath: instancePath + "/reportHistory/lastSeq",
                    schemaPath: "#/oneOf/0/properties/reportHistory/properties/lastSeq/type",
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
                if (typeof data7 == "number" && isFinite(data7)) {
                  if (data7 > 9007199254740991 || isNaN(data7)) {
                    const err23 = {
                      instancePath: instancePath + "/reportHistory/lastSeq",
                      schemaPath: "#/oneOf/0/properties/reportHistory/properties/lastSeq/maximum",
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
                  if (data7 < 0 || isNaN(data7)) {
                    const err24 = {
                      instancePath: instancePath + "/reportHistory/lastSeq",
                      schemaPath: "#/oneOf/0/properties/reportHistory/properties/lastSeq/minimum",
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
              if (data6.count !== undefined) {
                let data8 = data6.count;
                if (!(typeof data8 == "number" && !(data8 % 1) && !isNaN(data8) && isFinite(data8))) {
                  const err25 = {
                    instancePath: instancePath + "/reportHistory/count",
                    schemaPath: "#/oneOf/0/properties/reportHistory/properties/count/type",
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
                      instancePath: instancePath + "/reportHistory/count",
                      schemaPath: "#/oneOf/0/properties/reportHistory/properties/count/maximum",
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
                      instancePath: instancePath + "/reportHistory/count",
                      schemaPath: "#/oneOf/0/properties/reportHistory/properties/count/minimum",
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
                instancePath: instancePath + "/reportHistory",
                schemaPath: "#/oneOf/0/properties/reportHistory/type",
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
        var props0 = true;
      } else if (tag0 === "cancelled") {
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
          if (data.stepId === undefined) {
            const err31 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "stepId" },
              message: "must have required property '" + "stepId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err31];
            } else {
              vErrors.push(err31);
            }
            errors++;
          }
          if (data.reason === undefined) {
            const err32 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "reason" },
              message: "must have required property '" + "reason" + "'",
            };
            if (vErrors === null) {
              vErrors = [err32];
            } else {
              vErrors.push(err32);
            }
            errors++;
          }
          for (const key3 in data) {
            if (!(key3 === "variant" || key3 === "stepId" || key3 === "reason")) {
              const err33 = {
                instancePath,
                schemaPath: "#/oneOf/1/additionalProperties",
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
            if ("cancelled" !== data.variant) {
              const err34 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/1/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "cancelled" },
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
          if (data.stepId !== undefined) {
            let data10 = data.stepId;
            if (typeof data10 === "string") {
              if (!pattern4.test(data10)) {
                const err35 = {
                  instancePath: instancePath + "/stepId",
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
                instancePath: instancePath + "/stepId",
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
          if (data.reason !== undefined) {
            let data11 = data.reason;
            if (typeof data11 !== "string") {
              const err37 = {
                instancePath: instancePath + "/reason",
                schemaPath: "#/oneOf/1/properties/reason/type",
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
            if (!(data11 === "item_cancelled" || data11 === "owner_cancelled")) {
              const err38 = {
                instancePath: instancePath + "/reason",
                schemaPath: "#/oneOf/1/properties/reason/enum",
                keyword: "enum",
                params: { allowedValues: schema73.oneOf[1].properties.reason.enum },
                message: "must be equal to one of the allowed values",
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
  validate30.errors = vErrors;
  evaluated0.props = props0;
  return errors === 0;
}
validate30.evaluated = { dynamicProps: true, dynamicItems: false };
function validate29(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:human-desk:HumanStepClosedSignal:1" */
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
      if (!(key0 === "projectId" || key0 === "assignmentId" || key0 === "outcome")) {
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
    if (data.outcome !== undefined) {
      if (
        !validate30(data.outcome, {
          instancePath: instancePath + "/outcome",
          parentData: data,
          parentDataProperty: "outcome",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate30.errors : vErrors.concat(validate30.errors);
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
  validate29.errors = vErrors;
  return errors === 0;
}
validate29.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateHumanStepList = validate34;
const schema80 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:human-desk:HumanStepList:1",
  title: "HumanStepList",
  $comment: "lifecycle: draft. The owning feature sets the final fields before it moves to published.",
  description:
    "Paged response of GET /v1/projects/{projectId}/human-steps: open or filtered human steps ordered with blocking steps first, then oldest, with an opaque cursor when more pages follow.",
  type: "object",
  additionalProperties: false,
  required: ["items"],
  properties: {
    items: { type: "array", maxItems: 200, items: { $ref: "urn:factory:human-desk:HumanStepSummary:1" } },
    nextCursor: { type: "string", pattern: "^[A-Za-z0-9_-]{1,512}$" },
  },
};
const schema81 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:human-desk:HumanStepSummary:1",
  title: "HumanStepSummary",
  $comment: "lifecycle: draft. The owning feature sets the final fields before it moves to published.",
  description: "One entry in the list returned by GET /v1/projects/{projectId}/human-steps.",
  type: "object",
  additionalProperties: false,
  required: ["stepId", "projectId", "state", "recipe", "goal", "waitingCount", "createdAt"],
  properties: {
    stepId: { $ref: "urn:factory:common:Id:1" },
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    state: { type: "string", enum: ["preparing", "with_human", "reported", "verifying", "done", "cancelled"] },
    recipe: { $ref: "urn:factory:human-desk:HumanStepRecipe:1" },
    goal: { type: "string", minLength: 1, maxLength: 500 },
    waitingCount: { type: "integer", minimum: 0, maximum: 9007199254740991 },
    createdAt: { $ref: "urn:factory:common:Instant:1" },
    nextCheckAt: { $ref: "urn:factory:common:Instant:1" },
  },
};
const schema84 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:human-desk:HumanStepRecipe:1",
  title: "HumanStepRecipe",
  $comment: "lifecycle: draft. The owning feature sets the final fields before it moves to published.",
  description:
    "Closed union of human-step recipes and their typed parameters. Reviewed connector code supplies every command, link and verification check for each recipe; callers supply only these parameters.",
  type: "object",
  discriminator: { propertyName: "variant" },
  oneOf: [
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "bindingRef"],
      properties: { variant: { const: "connector_setup" }, bindingRef: { $ref: "urn:factory:common:Id:1" } },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "bindingRef", "detectionId"],
      properties: {
        variant: { const: "credential_rotate" },
        bindingRef: { $ref: "urn:factory:common:Id:1" },
        detectionId: { $ref: "urn:factory:common:Id:1" },
      },
    },
  ],
};
function validate36(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:human-desk:HumanStepRecipe:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate36.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (data && typeof data == "object" && !Array.isArray(data)) {
    const tag0 = data.variant;
    if (typeof tag0 == "string") {
      if (tag0 === "connector_setup") {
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
          if (data.bindingRef === undefined) {
            const err1 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "bindingRef" },
              message: "must have required property '" + "bindingRef" + "'",
            };
            if (vErrors === null) {
              vErrors = [err1];
            } else {
              vErrors.push(err1);
            }
            errors++;
          }
          for (const key0 in data) {
            if (!(key0 === "variant" || key0 === "bindingRef")) {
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
            if ("connector_setup" !== data.variant) {
              const err3 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/0/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "connector_setup" },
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
          if (data.bindingRef !== undefined) {
            let data1 = data.bindingRef;
            if (typeof data1 === "string") {
              if (!pattern4.test(data1)) {
                const err4 = {
                  instancePath: instancePath + "/bindingRef",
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
                instancePath: instancePath + "/bindingRef",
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
      } else if (tag0 === "credential_rotate") {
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
          if (data.bindingRef === undefined) {
            const err8 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "bindingRef" },
              message: "must have required property '" + "bindingRef" + "'",
            };
            if (vErrors === null) {
              vErrors = [err8];
            } else {
              vErrors.push(err8);
            }
            errors++;
          }
          if (data.detectionId === undefined) {
            const err9 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "detectionId" },
              message: "must have required property '" + "detectionId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err9];
            } else {
              vErrors.push(err9);
            }
            errors++;
          }
          for (const key1 in data) {
            if (!(key1 === "variant" || key1 === "bindingRef" || key1 === "detectionId")) {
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
            if ("credential_rotate" !== data.variant) {
              const err11 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/1/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "credential_rotate" },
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
          if (data.bindingRef !== undefined) {
            let data3 = data.bindingRef;
            if (typeof data3 === "string") {
              if (!pattern4.test(data3)) {
                const err12 = {
                  instancePath: instancePath + "/bindingRef",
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
                instancePath: instancePath + "/bindingRef",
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
          if (data.detectionId !== undefined) {
            let data4 = data.detectionId;
            if (typeof data4 === "string") {
              if (!pattern4.test(data4)) {
                const err14 = {
                  instancePath: instancePath + "/detectionId",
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
                instancePath: instancePath + "/detectionId",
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
            schemaPath: "#/oneOf/1/type",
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
      } else {
        const err17 = {
          instancePath,
          schemaPath: "#/discriminator",
          keyword: "discriminator",
          params: { error: "mapping", tag: "variant", tagValue: tag0 },
          message: 'value of tag "variant" must be in oneOf',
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
        schemaPath: "#/discriminator",
        keyword: "discriminator",
        params: { error: "tag", tag: "variant", tagValue: tag0 },
        message: 'tag "variant" must be string',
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
  validate36.errors = vErrors;
  evaluated0.props = props0;
  return errors === 0;
}
validate36.evaluated = { dynamicProps: true, dynamicItems: false };
function validate35(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:human-desk:HumanStepSummary:1" */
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
    if (data.stepId === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "stepId" },
        message: "must have required property '" + "stepId" + "'",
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
    if (data.recipe === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "recipe" },
        message: "must have required property '" + "recipe" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.goal === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "goal" },
        message: "must have required property '" + "goal" + "'",
      };
      if (vErrors === null) {
        vErrors = [err4];
      } else {
        vErrors.push(err4);
      }
      errors++;
    }
    if (data.waitingCount === undefined) {
      const err5 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "waitingCount" },
        message: "must have required property '" + "waitingCount" + "'",
      };
      if (vErrors === null) {
        vErrors = [err5];
      } else {
        vErrors.push(err5);
      }
      errors++;
    }
    if (data.createdAt === undefined) {
      const err6 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "createdAt" },
        message: "must have required property '" + "createdAt" + "'",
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
          key0 === "stepId" ||
          key0 === "projectId" ||
          key0 === "state" ||
          key0 === "recipe" ||
          key0 === "goal" ||
          key0 === "waitingCount" ||
          key0 === "createdAt" ||
          key0 === "nextCheckAt"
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
    if (data.stepId !== undefined) {
      let data0 = data.stepId;
      if (typeof data0 === "string") {
        if (!pattern4.test(data0)) {
          const err8 = {
            instancePath: instancePath + "/stepId",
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
          instancePath: instancePath + "/stepId",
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
    if (data.projectId !== undefined) {
      let data1 = data.projectId;
      if (typeof data1 === "string") {
        if (!pattern4.test(data1)) {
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
    if (data.state !== undefined) {
      let data2 = data.state;
      if (typeof data2 !== "string") {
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
          data2 === "preparing" ||
          data2 === "with_human" ||
          data2 === "reported" ||
          data2 === "verifying" ||
          data2 === "done" ||
          data2 === "cancelled"
        )
      ) {
        const err13 = {
          instancePath: instancePath + "/state",
          schemaPath: "#/properties/state/enum",
          keyword: "enum",
          params: { allowedValues: schema81.properties.state.enum },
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
    if (data.recipe !== undefined) {
      if (
        !validate36(data.recipe, {
          instancePath: instancePath + "/recipe",
          parentData: data,
          parentDataProperty: "recipe",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate36.errors : vErrors.concat(validate36.errors);
        errors = vErrors.length;
      }
    }
    if (data.goal !== undefined) {
      let data4 = data.goal;
      if (typeof data4 === "string") {
        if (func1(data4) > 500) {
          const err14 = {
            instancePath: instancePath + "/goal",
            schemaPath: "#/properties/goal/maxLength",
            keyword: "maxLength",
            params: { limit: 500 },
            message: "must NOT have more than 500 characters",
          };
          if (vErrors === null) {
            vErrors = [err14];
          } else {
            vErrors.push(err14);
          }
          errors++;
        }
        if (func1(data4) < 1) {
          const err15 = {
            instancePath: instancePath + "/goal",
            schemaPath: "#/properties/goal/minLength",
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
          instancePath: instancePath + "/goal",
          schemaPath: "#/properties/goal/type",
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
    if (data.waitingCount !== undefined) {
      let data5 = data.waitingCount;
      if (!(typeof data5 == "number" && !(data5 % 1) && !isNaN(data5) && isFinite(data5))) {
        const err17 = {
          instancePath: instancePath + "/waitingCount",
          schemaPath: "#/properties/waitingCount/type",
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
      if (typeof data5 == "number" && isFinite(data5)) {
        if (data5 > 9007199254740991 || isNaN(data5)) {
          const err18 = {
            instancePath: instancePath + "/waitingCount",
            schemaPath: "#/properties/waitingCount/maximum",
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
        if (data5 < 0 || isNaN(data5)) {
          const err19 = {
            instancePath: instancePath + "/waitingCount",
            schemaPath: "#/properties/waitingCount/minimum",
            keyword: "minimum",
            params: { comparison: ">=", limit: 0 },
            message: "must be >= 0",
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
    if (data.createdAt !== undefined) {
      let data6 = data.createdAt;
      if (typeof data6 === "string") {
        if (!pattern8.test(data6)) {
          const err20 = {
            instancePath: instancePath + "/createdAt",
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
            instancePath: instancePath + "/createdAt",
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
          instancePath: instancePath + "/createdAt",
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
    if (data.nextCheckAt !== undefined) {
      let data7 = data.nextCheckAt;
      if (typeof data7 === "string") {
        if (!pattern8.test(data7)) {
          const err23 = {
            instancePath: instancePath + "/nextCheckAt",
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
            instancePath: instancePath + "/nextCheckAt",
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
          instancePath: instancePath + "/nextCheckAt",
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
  validate35.errors = vErrors;
  return errors === 0;
}
validate35.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
const pattern51 = new RegExp("^[A-Za-z0-9_-]{1,512}$", "u");
function validate34(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:human-desk:HumanStepList:1" */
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
    if (data.items === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "items" },
        message: "must have required property '" + "items" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "items" || key0 === "nextCursor")) {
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
    if (data.items !== undefined) {
      let data0 = data.items;
      if (Array.isArray(data0)) {
        if (data0.length > 200) {
          const err2 = {
            instancePath: instancePath + "/items",
            schemaPath: "#/properties/items/maxItems",
            keyword: "maxItems",
            params: { limit: 200 },
            message: "must NOT have more than 200 items",
          };
          if (vErrors === null) {
            vErrors = [err2];
          } else {
            vErrors.push(err2);
          }
          errors++;
        }
        const len0 = data0.length;
        for (let i0 = 0; i0 < len0; i0++) {
          if (
            !validate35(data0[i0], {
              instancePath: instancePath + "/items/" + i0,
              parentData: data0,
              parentDataProperty: i0,
              rootData,
              dynamicAnchors,
            })
          ) {
            vErrors = vErrors === null ? validate35.errors : vErrors.concat(validate35.errors);
            errors = vErrors.length;
          }
        }
      } else {
        const err3 = {
          instancePath: instancePath + "/items",
          schemaPath: "#/properties/items/type",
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
    if (data.nextCursor !== undefined) {
      let data2 = data.nextCursor;
      if (typeof data2 === "string") {
        if (!pattern51.test(data2)) {
          const err4 = {
            instancePath: instancePath + "/nextCursor",
            schemaPath: "#/properties/nextCursor/pattern",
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
          instancePath: instancePath + "/nextCursor",
          schemaPath: "#/properties/nextCursor/type",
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
  validate34.errors = vErrors;
  return errors === 0;
}
validate34.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateHumanStepObservationRequest = validate39;
const schema90 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:human-desk:HumanStepObservationRequest:1",
  title: "HumanStepObservationRequest",
  $comment: "lifecycle: draft. The owning feature sets the final fields before it moves to published.",
  description:
    "The input of humanDesk.observeStep.v1: check the external system for a human step under a monotonically increasing observation sequence number.",
  type: "object",
  additionalProperties: false,
  required: ["stepId", "scope", "observationSeq"],
  properties: {
    stepId: { $ref: "urn:factory:common:Id:1" },
    scope: { $ref: "urn:factory:common:Scope:1" },
    observationSeq: { type: "integer", minimum: 1, maximum: 9007199254740991 },
  },
};
const schema92 = {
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
const schema97 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:RunId:1",
  title: "RunId",
  description: "One run of an assignment (kernel RunId).",
  type: "string",
  pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$",
  "x-factory-brand": "RunId",
};
function validate40(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:common:Scope:1" */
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
  validate40.errors = vErrors;
  return errors === 0;
}
validate40.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
function validate39(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:human-desk:HumanStepObservationRequest:1" */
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
    if (data.stepId === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "stepId" },
        message: "must have required property '" + "stepId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.scope === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "scope" },
        message: "must have required property '" + "scope" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.observationSeq === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "observationSeq" },
        message: "must have required property '" + "observationSeq" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "stepId" || key0 === "scope" || key0 === "observationSeq")) {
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
    if (data.stepId !== undefined) {
      let data0 = data.stepId;
      if (typeof data0 === "string") {
        if (!pattern4.test(data0)) {
          const err4 = {
            instancePath: instancePath + "/stepId",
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
          instancePath: instancePath + "/stepId",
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
    if (data.scope !== undefined) {
      if (
        !validate40(data.scope, {
          instancePath: instancePath + "/scope",
          parentData: data,
          parentDataProperty: "scope",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate40.errors : vErrors.concat(validate40.errors);
        errors = vErrors.length;
      }
    }
    if (data.observationSeq !== undefined) {
      let data2 = data.observationSeq;
      if (!(typeof data2 == "number" && !(data2 % 1) && !isNaN(data2) && isFinite(data2))) {
        const err6 = {
          instancePath: instancePath + "/observationSeq",
          schemaPath: "#/properties/observationSeq/type",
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
      if (typeof data2 == "number" && isFinite(data2)) {
        if (data2 > 9007199254740991 || isNaN(data2)) {
          const err7 = {
            instancePath: instancePath + "/observationSeq",
            schemaPath: "#/properties/observationSeq/maximum",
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
        if (data2 < 1 || isNaN(data2)) {
          const err8 = {
            instancePath: instancePath + "/observationSeq",
            schemaPath: "#/properties/observationSeq/minimum",
            keyword: "minimum",
            params: { comparison: ">=", limit: 1 },
            message: "must be >= 1",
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
  validate39.errors = vErrors;
  return errors === 0;
}
validate39.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateHumanStepPreparation = validate42;
const schema99 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:human-desk:HumanStepPreparation:1",
  title: "HumanStepPreparation",
  $comment: "lifecycle: draft. The owning feature sets the final fields before it moves to published.",
  description:
    "What an agent supplies when requesting a human step: the closed recipe, why the work needs it now, InputRef references to what was already prepared, and optional plain-text notes without control or bidirectional characters. Serialized UTF-8 size is capped at 16 KiB (rule human-step-size). Has no field for commands, links, checks, targets or assignees; secret scanning runs at runtime in feature-human-desk via platform-scan.",
  type: "object",
  additionalProperties: false,
  required: ["recipe", "reason", "prepared"],
  properties: {
    recipe: { $ref: "urn:factory:human-desk:HumanStepRecipe:1" },
    reason: {
      type: "string",
      minLength: 1,
      maxLength: 500,
      pattern: "^[^\\u0000-\\u001F\\u007F-\\u009F\\u061C\\u200E\\u200F\\u2028-\\u202E\\u2066-\\u2069]+$",
    },
    prepared: { type: "array", maxItems: 32, items: { $ref: "urn:factory:common:InputRef:1" } },
    notes: {
      type: "string",
      minLength: 1,
      maxLength: 8192,
      pattern: "^[^\\u0000-\\u001F\\u007F-\\u009F\\u061C\\u200E\\u200F\\u2028-\\u202E\\u2066-\\u2069]+$",
    },
  },
};
const schema100 = {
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
const pattern60 = new RegExp("^[a-z][a-z0-9_]{0,63}$", "u");
function validate44(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:common:InputRef:1" */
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
        if (!pattern60.test(data0)) {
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
        if (!pattern5.test(data3)) {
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
  validate44.errors = vErrors;
  return errors === 0;
}
validate44.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
const pattern59 = new RegExp(
  "^[^\\u0000-\\u001F\\u007F-\\u009F\\u061C\\u200E\\u200F\\u2028-\\u202E\\u2066-\\u2069]+$",
  "u",
);
function validate42(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:human-desk:HumanStepPreparation:1" */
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
    if (data.recipe === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "recipe" },
        message: "must have required property '" + "recipe" + "'",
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
    if (data.prepared === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "prepared" },
        message: "must have required property '" + "prepared" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "recipe" || key0 === "reason" || key0 === "prepared" || key0 === "notes")) {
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
    if (data.recipe !== undefined) {
      if (
        !validate36(data.recipe, {
          instancePath: instancePath + "/recipe",
          parentData: data,
          parentDataProperty: "recipe",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate36.errors : vErrors.concat(validate36.errors);
        errors = vErrors.length;
      }
    }
    if (data.reason !== undefined) {
      let data1 = data.reason;
      if (typeof data1 === "string") {
        if (func1(data1) > 500) {
          const err4 = {
            instancePath: instancePath + "/reason",
            schemaPath: "#/properties/reason/maxLength",
            keyword: "maxLength",
            params: { limit: 500 },
            message: "must NOT have more than 500 characters",
          };
          if (vErrors === null) {
            vErrors = [err4];
          } else {
            vErrors.push(err4);
          }
          errors++;
        }
        if (func1(data1) < 1) {
          const err5 = {
            instancePath: instancePath + "/reason",
            schemaPath: "#/properties/reason/minLength",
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
        if (!pattern59.test(data1)) {
          const err6 = {
            instancePath: instancePath + "/reason",
            schemaPath: "#/properties/reason/pattern",
            keyword: "pattern",
            params: {
              pattern: "^[^\\u0000-\\u001F\\u007F-\\u009F\\u061C\\u200E\\u200F\\u2028-\\u202E\\u2066-\\u2069]+$",
            },
            message:
              'must match pattern "' +
              "^[^\\u0000-\\u001F\\u007F-\\u009F\\u061C\\u200E\\u200F\\u2028-\\u202E\\u2066-\\u2069]+$" +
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
          instancePath: instancePath + "/reason",
          schemaPath: "#/properties/reason/type",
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
    if (data.prepared !== undefined) {
      let data2 = data.prepared;
      if (Array.isArray(data2)) {
        if (data2.length > 32) {
          const err8 = {
            instancePath: instancePath + "/prepared",
            schemaPath: "#/properties/prepared/maxItems",
            keyword: "maxItems",
            params: { limit: 32 },
            message: "must NOT have more than 32 items",
          };
          if (vErrors === null) {
            vErrors = [err8];
          } else {
            vErrors.push(err8);
          }
          errors++;
        }
        const len0 = data2.length;
        for (let i0 = 0; i0 < len0; i0++) {
          if (
            !validate44(data2[i0], {
              instancePath: instancePath + "/prepared/" + i0,
              parentData: data2,
              parentDataProperty: i0,
              rootData,
              dynamicAnchors,
            })
          ) {
            vErrors = vErrors === null ? validate44.errors : vErrors.concat(validate44.errors);
            errors = vErrors.length;
          }
        }
      } else {
        const err9 = {
          instancePath: instancePath + "/prepared",
          schemaPath: "#/properties/prepared/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err9];
        } else {
          vErrors.push(err9);
        }
        errors++;
      }
    }
    if (data.notes !== undefined) {
      let data4 = data.notes;
      if (typeof data4 === "string") {
        if (func1(data4) > 8192) {
          const err10 = {
            instancePath: instancePath + "/notes",
            schemaPath: "#/properties/notes/maxLength",
            keyword: "maxLength",
            params: { limit: 8192 },
            message: "must NOT have more than 8192 characters",
          };
          if (vErrors === null) {
            vErrors = [err10];
          } else {
            vErrors.push(err10);
          }
          errors++;
        }
        if (func1(data4) < 1) {
          const err11 = {
            instancePath: instancePath + "/notes",
            schemaPath: "#/properties/notes/minLength",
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
        if (!pattern59.test(data4)) {
          const err12 = {
            instancePath: instancePath + "/notes",
            schemaPath: "#/properties/notes/pattern",
            keyword: "pattern",
            params: {
              pattern: "^[^\\u0000-\\u001F\\u007F-\\u009F\\u061C\\u200E\\u200F\\u2028-\\u202E\\u2066-\\u2069]+$",
            },
            message:
              'must match pattern "' +
              "^[^\\u0000-\\u001F\\u007F-\\u009F\\u061C\\u200E\\u200F\\u2028-\\u202E\\u2066-\\u2069]+$" +
              '"',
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
          instancePath: instancePath + "/notes",
          schemaPath: "#/properties/notes/type",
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
  validate42.errors = vErrors;
  return errors === 0;
}
validate42.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateHumanStepRecipe = validate36;
export const validateHumanStepRefusal = validate46;
const schema104 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:human-desk:HumanStepRefusal:1",
  title: "HumanStepRefusal",
  $comment: "lifecycle: draft. The owning feature sets the final fields before it moves to published.",
  description:
    "Typed refusal returned when a human step cannot be opened or joined, covering unsupported steps, invalid parameters, detected secrets and prior owner cancellation. Carries closed codes only, with no free text; the message is rendered where it is shown.",
  type: "object",
  additionalProperties: false,
  required: ["refused", "reason"],
  properties: {
    refused: { const: true },
    reason: {
      type: "string",
      enum: ["unsupported_step", "invalid_parameters", "secret_detected", "declined_by_owner"],
    },
  },
};
function validate46(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:human-desk:HumanStepRefusal:1" */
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
      if (!(key0 === "refused" || key0 === "reason")) {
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
    if (data.reason !== undefined) {
      let data1 = data.reason;
      if (typeof data1 !== "string") {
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
      if (
        !(
          data1 === "unsupported_step" ||
          data1 === "invalid_parameters" ||
          data1 === "secret_detected" ||
          data1 === "declined_by_owner"
        )
      ) {
        const err5 = {
          instancePath: instancePath + "/reason",
          schemaPath: "#/properties/reason/enum",
          keyword: "enum",
          params: { allowedValues: schema104.properties.reason.enum },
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
  validate46.errors = vErrors;
  return errors === 0;
}
validate46.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateHumanStepRequest = validate47;
const schema105 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:human-desk:HumanStepRequest:1",
  title: "HumanStepRequest",
  $comment: "lifecycle: draft. The owning feature sets the final fields before it moves to published.",
  description:
    "Input to humanDesk.requestStep.v1: open or join a human step from a work item workflow, either via a missing-credential route (with a closed reason code) or a reference to an agent preparation stored over the API path. Carries no free text so secrets cannot enter workflow history. When scope.assignmentId is present, it must equal assignmentId (rule assignment-consistent).",
  type: "object",
  additionalProperties: false,
  required: ["scope", "assignmentId", "commandId", "origin"],
  properties: {
    scope: { $ref: "urn:factory:common:Scope:1" },
    assignmentId: { $ref: "urn:factory:common:AssignmentId:1" },
    commandId: { $ref: "urn:factory:common:CommandId:1" },
    origin: {
      type: "object",
      discriminator: { propertyName: "variant" },
      oneOf: [
        {
          type: "object",
          additionalProperties: false,
          required: ["variant", "bindingRef", "effectClass", "reason"],
          properties: {
            variant: { const: "missing_credential" },
            bindingRef: { $ref: "urn:factory:common:Id:1" },
            effectClass: { type: "string", pattern: "^[a-z][a-z0-9_]{0,63}$" },
            reason: {
              type: "string",
              enum: [
                "missing_binding",
                "binding_unverified",
                "binding_failing",
                "credential_expired",
                "credential_revoked",
              ],
            },
          },
        },
        {
          type: "object",
          additionalProperties: false,
          required: ["variant", "preparationRef"],
          properties: { variant: { const: "agent_request" }, preparationRef: { type: "string", format: "uuid" } },
        },
      ],
    },
  },
};
function validate47(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:human-desk:HumanStepRequest:1" */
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
    if (data.commandId === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "commandId" },
        message: "must have required property '" + "commandId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.origin === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "origin" },
        message: "must have required property '" + "origin" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "scope" || key0 === "assignmentId" || key0 === "commandId" || key0 === "origin")) {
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
    if (data.scope !== undefined) {
      if (
        !validate40(data.scope, {
          instancePath: instancePath + "/scope",
          parentData: data,
          parentDataProperty: "scope",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate40.errors : vErrors.concat(validate40.errors);
        errors = vErrors.length;
      }
    }
    if (data.assignmentId !== undefined) {
      let data1 = data.assignmentId;
      if (typeof data1 === "string") {
        if (!pattern4.test(data1)) {
          const err5 = {
            instancePath: instancePath + "/assignmentId",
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
          instancePath: instancePath + "/assignmentId",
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
    if (data.commandId !== undefined) {
      let data2 = data.commandId;
      if (typeof data2 === "string") {
        if (!pattern4.test(data2)) {
          const err7 = {
            instancePath: instancePath + "/commandId",
            schemaPath: "urn:factory:common:CommandId:1/pattern",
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
          instancePath: instancePath + "/commandId",
          schemaPath: "urn:factory:common:CommandId:1/type",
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
    if (data.origin !== undefined) {
      let data3 = data.origin;
      if (data3 && typeof data3 == "object" && !Array.isArray(data3)) {
        const tag0 = data3.variant;
        if (typeof tag0 == "string") {
          if (tag0 === "missing_credential") {
            if (data3 && typeof data3 == "object" && !Array.isArray(data3)) {
              if (data3.variant === undefined) {
                const err9 = {
                  instancePath: instancePath + "/origin",
                  schemaPath: "#/properties/origin/oneOf/0/required",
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
              if (data3.bindingRef === undefined) {
                const err10 = {
                  instancePath: instancePath + "/origin",
                  schemaPath: "#/properties/origin/oneOf/0/required",
                  keyword: "required",
                  params: { missingProperty: "bindingRef" },
                  message: "must have required property '" + "bindingRef" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err10];
                } else {
                  vErrors.push(err10);
                }
                errors++;
              }
              if (data3.effectClass === undefined) {
                const err11 = {
                  instancePath: instancePath + "/origin",
                  schemaPath: "#/properties/origin/oneOf/0/required",
                  keyword: "required",
                  params: { missingProperty: "effectClass" },
                  message: "must have required property '" + "effectClass" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err11];
                } else {
                  vErrors.push(err11);
                }
                errors++;
              }
              if (data3.reason === undefined) {
                const err12 = {
                  instancePath: instancePath + "/origin",
                  schemaPath: "#/properties/origin/oneOf/0/required",
                  keyword: "required",
                  params: { missingProperty: "reason" },
                  message: "must have required property '" + "reason" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err12];
                } else {
                  vErrors.push(err12);
                }
                errors++;
              }
              for (const key1 in data3) {
                if (!(key1 === "variant" || key1 === "bindingRef" || key1 === "effectClass" || key1 === "reason")) {
                  const err13 = {
                    instancePath: instancePath + "/origin",
                    schemaPath: "#/properties/origin/oneOf/0/additionalProperties",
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
              if (data3.variant !== undefined) {
                if ("missing_credential" !== data3.variant) {
                  const err14 = {
                    instancePath: instancePath + "/origin/variant",
                    schemaPath: "#/properties/origin/oneOf/0/properties/variant/const",
                    keyword: "const",
                    params: { allowedValue: "missing_credential" },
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
              if (data3.bindingRef !== undefined) {
                let data5 = data3.bindingRef;
                if (typeof data5 === "string") {
                  if (!pattern4.test(data5)) {
                    const err15 = {
                      instancePath: instancePath + "/origin/bindingRef",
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
                    instancePath: instancePath + "/origin/bindingRef",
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
              if (data3.effectClass !== undefined) {
                let data6 = data3.effectClass;
                if (typeof data6 === "string") {
                  if (!pattern60.test(data6)) {
                    const err17 = {
                      instancePath: instancePath + "/origin/effectClass",
                      schemaPath: "#/properties/origin/oneOf/0/properties/effectClass/pattern",
                      keyword: "pattern",
                      params: { pattern: "^[a-z][a-z0-9_]{0,63}$" },
                      message: 'must match pattern "' + "^[a-z][a-z0-9_]{0,63}$" + '"',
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
                    instancePath: instancePath + "/origin/effectClass",
                    schemaPath: "#/properties/origin/oneOf/0/properties/effectClass/type",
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
              if (data3.reason !== undefined) {
                let data7 = data3.reason;
                if (typeof data7 !== "string") {
                  const err19 = {
                    instancePath: instancePath + "/origin/reason",
                    schemaPath: "#/properties/origin/oneOf/0/properties/reason/type",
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
                if (
                  !(
                    data7 === "missing_binding" ||
                    data7 === "binding_unverified" ||
                    data7 === "binding_failing" ||
                    data7 === "credential_expired" ||
                    data7 === "credential_revoked"
                  )
                ) {
                  const err20 = {
                    instancePath: instancePath + "/origin/reason",
                    schemaPath: "#/properties/origin/oneOf/0/properties/reason/enum",
                    keyword: "enum",
                    params: { allowedValues: schema105.properties.origin.oneOf[0].properties.reason.enum },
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
                instancePath: instancePath + "/origin",
                schemaPath: "#/properties/origin/oneOf/0/type",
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
            var props0 = true;
          } else if (tag0 === "agent_request") {
            if (data3 && typeof data3 == "object" && !Array.isArray(data3)) {
              if (data3.variant === undefined) {
                const err22 = {
                  instancePath: instancePath + "/origin",
                  schemaPath: "#/properties/origin/oneOf/1/required",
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
              if (data3.preparationRef === undefined) {
                const err23 = {
                  instancePath: instancePath + "/origin",
                  schemaPath: "#/properties/origin/oneOf/1/required",
                  keyword: "required",
                  params: { missingProperty: "preparationRef" },
                  message: "must have required property '" + "preparationRef" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err23];
                } else {
                  vErrors.push(err23);
                }
                errors++;
              }
              for (const key2 in data3) {
                if (!(key2 === "variant" || key2 === "preparationRef")) {
                  const err24 = {
                    instancePath: instancePath + "/origin",
                    schemaPath: "#/properties/origin/oneOf/1/additionalProperties",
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
              if (data3.variant !== undefined) {
                if ("agent_request" !== data3.variant) {
                  const err25 = {
                    instancePath: instancePath + "/origin/variant",
                    schemaPath: "#/properties/origin/oneOf/1/properties/variant/const",
                    keyword: "const",
                    params: { allowedValue: "agent_request" },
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
              if (data3.preparationRef !== undefined) {
                let data9 = data3.preparationRef;
                if (typeof data9 === "string") {
                  if (!formats10(data9)) {
                    const err26 = {
                      instancePath: instancePath + "/origin/preparationRef",
                      schemaPath: "#/properties/origin/oneOf/1/properties/preparationRef/format",
                      keyword: "format",
                      params: { format: "uuid" },
                      message: 'must match format "' + "uuid" + '"',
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
                    instancePath: instancePath + "/origin/preparationRef",
                    schemaPath: "#/properties/origin/oneOf/1/properties/preparationRef/type",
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
                instancePath: instancePath + "/origin",
                schemaPath: "#/properties/origin/oneOf/1/type",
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
              instancePath: instancePath + "/origin",
              schemaPath: "#/properties/origin/discriminator",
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
            instancePath: instancePath + "/origin",
            schemaPath: "#/properties/origin/discriminator",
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
          instancePath: instancePath + "/origin",
          schemaPath: "#/properties/origin/type",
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
  validate47.errors = vErrors;
  return errors === 0;
}
validate47.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateHumanStepRequestedSignal = validate49;
const schema109 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:human-desk:HumanStepRequestedSignal:1",
  title: "HumanStepRequestedSignal",
  $comment: "lifecycle: draft. The owning feature sets the final fields before it moves to published.",
  description:
    "The dispatcher signals one waiting assignment per (stepId, assignmentId) in the project. Start or attach to the same step workflow for every waiter.",
  type: "object",
  additionalProperties: false,
  required: ["projectId", "stepId", "assignmentId"],
  properties: {
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    stepId: { $ref: "urn:factory:common:Id:1" },
    assignmentId: { $ref: "urn:factory:common:AssignmentId:1" },
  },
};
function validate49(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:human-desk:HumanStepRequestedSignal:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate49.evaluated;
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
    if (data.stepId === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "stepId" },
        message: "must have required property '" + "stepId" + "'",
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
    for (const key0 in data) {
      if (!(key0 === "projectId" || key0 === "stepId" || key0 === "assignmentId")) {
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
    if (data.stepId !== undefined) {
      let data1 = data.stepId;
      if (typeof data1 === "string") {
        if (!pattern4.test(data1)) {
          const err6 = {
            instancePath: instancePath + "/stepId",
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
          instancePath: instancePath + "/stepId",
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
      let data2 = data.assignmentId;
      if (typeof data2 === "string") {
        if (!pattern4.test(data2)) {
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
  validate49.errors = vErrors;
  return errors === 0;
}
validate49.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateHumanStepStart = validate50;
const schema113 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:human-desk:HumanStepStart:1",
  title: "HumanStepStart",
  $comment: "lifecycle: draft. The owning feature sets the final fields before it moves to published.",
  description:
    "The input that starts the child workflow humanDesk.HumanStepWorkflow.v1 for one human-only step. Target, recipe, instructions and assignee live on the durable step row, not in Temporal history.",
  type: "object",
  additionalProperties: false,
  required: ["stepId", "scope"],
  properties: { stepId: { $ref: "urn:factory:common:Id:1" }, scope: { $ref: "urn:factory:common:Scope:1" } },
};
function validate50(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:human-desk:HumanStepStart:1" */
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
    if (data.stepId === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "stepId" },
        message: "must have required property '" + "stepId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.scope === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "scope" },
        message: "must have required property '" + "scope" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "stepId" || key0 === "scope")) {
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
    if (data.stepId !== undefined) {
      let data0 = data.stepId;
      if (typeof data0 === "string") {
        if (!pattern4.test(data0)) {
          const err3 = {
            instancePath: instancePath + "/stepId",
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
          instancePath: instancePath + "/stepId",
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
    if (data.scope !== undefined) {
      if (
        !validate40(data.scope, {
          instancePath: instancePath + "/scope",
          parentData: data,
          parentDataProperty: "scope",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate40.errors : vErrors.concat(validate40.errors);
        errors = vErrors.length;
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
  validate50.errors = vErrors;
  return errors === 0;
}
validate50.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateHumanStepSummary = validate35;
export const validateHumanStepView = validate52;
const schema115 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:human-desk:HumanStepView:1",
  title: "HumanStepView",
  $comment: "lifecycle: draft. The owning feature sets the final fields before it moves to published.",
  description:
    "Response of GET /v1/projects/{projectId}/human-steps/{id}: state, instructions, paged reports, last verification observation, next check time and paged waiting tasks. Requires a human assignee and instructions whenever the step waits for the person (rule human-step-view). Reports are pending until the workflow judges them. Under the step lock, recordStep marks every pending report as late_report at close and the route marks subsequent reports late. A withdrawn waiter ends as cancelled even when the shared step later succeeds.",
  type: "object",
  additionalProperties: false,
  required: ["stepId", "projectId", "state", "recipe", "assignee", "reports", "waiters", "createdAt"],
  properties: {
    stepId: { $ref: "urn:factory:common:Id:1" },
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    state: { type: "string", enum: ["preparing", "with_human", "reported", "verifying", "done", "cancelled"] },
    recipe: { $ref: "urn:factory:human-desk:HumanStepRecipe:1" },
    assignee: { $ref: "urn:factory:common:ActorRef:1" },
    instructions: { $ref: "urn:factory:human-desk:Instructions:1" },
    reports: {
      type: "object",
      additionalProperties: false,
      required: ["items"],
      properties: {
        items: {
          type: "array",
          maxItems: 100,
          items: {
            type: "object",
            additionalProperties: false,
            required: ["reportId", "outcome", "text", "disposition", "receivedAt"],
            properties: {
              reportId: { $ref: "urn:factory:common:Id:1" },
              outcome: { type: "string", enum: ["done", "failed", "unsure"] },
              text: { type: "string", minLength: 1, maxLength: 8192 },
              outputCitationRef: { $ref: "urn:factory:common:Id:1" },
              disposition: { type: "string", enum: ["pending", "accepted", "late_report", "report_while_checking"] },
              receivedAt: { $ref: "urn:factory:common:Instant:1" },
            },
          },
        },
        nextCursor: { type: "string", pattern: "^[A-Za-z0-9_-]{1,512}$" },
      },
    },
    lastObservation: { $ref: "urn:factory:human-desk:ExternalObservation:1" },
    nextCheckAt: { $ref: "urn:factory:common:Instant:1" },
    waiters: {
      type: "object",
      additionalProperties: false,
      required: ["items"],
      properties: {
        items: {
          type: "array",
          maxItems: 200,
          items: {
            type: "object",
            additionalProperties: false,
            required: ["assignmentId", "itemId"],
            properties: {
              assignmentId: { $ref: "urn:factory:common:AssignmentId:1" },
              itemId: { $ref: "urn:factory:common:ItemId:1" },
              endedAs: { type: "string", enum: ["done", "cancelled"] },
            },
          },
        },
        nextCursor: { type: "string", pattern: "^[A-Za-z0-9_-]{1,512}$" },
      },
    },
    createdAt: { $ref: "urn:factory:common:Instant:1" },
    closedReason: { type: "string", enum: ["item_cancelled", "owner_cancelled"] },
  },
};
const func13 = Object.prototype.hasOwnProperty;
const schema118 = {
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
function validate54(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:common:ActorRef:1" */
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
          params: { allowedValues: schema118.properties.kind.enum },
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
  validate54.errors = vErrors;
  return errors === 0;
}
validate54.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
const schema123 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:human-desk:Instructions:1",
  title: "Instructions",
  $comment: "lifecycle: draft. The owning feature sets the final fields before it moves to published.",
  description:
    "Rendered self-contained instructions for a human step: connector-authored RecipeText merged with the initial closed diagnosis and the agent's reason and notes, clearly separated from commands and links. Enforces single-line printable ASCII commands, https links, no control or bidirectional characters, and a serialized UTF-8 byte cap (rule human-step-size); connector-approved HTTPS host allowlists and secret scanning run at runtime (see CHARTER.md).",
  type: "object",
  additionalProperties: false,
  required: [
    "goal",
    "whyHuman",
    "removal",
    "environment",
    "actions",
    "success",
    "failureModes",
    "reportBack",
    "missing",
    "agentReason",
  ],
  properties: {
    preamble: {
      type: "string",
      minLength: 1,
      maxLength: 500,
      pattern: "^[^\\u0000-\\u001F\\u007F-\\u009F\\u061C\\u200E\\u200F\\u2028-\\u202E\\u2066-\\u2069]+$",
    },
    goal: {
      type: "string",
      minLength: 1,
      maxLength: 500,
      pattern: "^[^\\u0000-\\u001F\\u007F-\\u009F\\u061C\\u200E\\u200F\\u2028-\\u202E\\u2066-\\u2069]+$",
    },
    whyHuman: {
      type: "string",
      minLength: 1,
      maxLength: 500,
      pattern: "^[^\\u0000-\\u001F\\u007F-\\u009F\\u061C\\u200E\\u200F\\u2028-\\u202E\\u2066-\\u2069]+$",
    },
    removal: {
      type: "string",
      minLength: 1,
      maxLength: 500,
      pattern: "^[^\\u0000-\\u001F\\u007F-\\u009F\\u061C\\u200E\\u200F\\u2028-\\u202E\\u2066-\\u2069]+$",
    },
    environment: {
      type: "object",
      additionalProperties: false,
      required: ["kind"],
      properties: {
        kind: { type: "string", enum: ["host_terminal", "browser", "both"] },
        workingDirectory: {
          type: "string",
          minLength: 1,
          maxLength: 512,
          pattern: "^[^\\u0000-\\u001F\\u007F-\\u009F\\u061C\\u200E\\u200F\\u2028-\\u202E\\u2066-\\u2069]+$",
        },
      },
    },
    actions: {
      type: "array",
      minItems: 1,
      maxItems: 32,
      items: {
        type: "object",
        discriminator: { propertyName: "variant" },
        oneOf: [
          {
            type: "object",
            additionalProperties: false,
            required: ["variant", "text"],
            properties: {
              variant: { const: "command" },
              text: {
                type: "string",
                minLength: 1,
                maxLength: 2048,
                pattern: "^[\\x21-\\x7E](?:[\\x20-\\x7E]{0,2046}[\\x21-\\x7E])?$",
              },
            },
          },
          {
            type: "object",
            additionalProperties: false,
            required: ["variant", "url", "what"],
            properties: {
              variant: { const: "visit" },
              url: {
                type: "string",
                format: "uri",
                maxLength: 2048,
                pattern: "^https://[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?(?::[0-9]{1,5})?(?:[/?#].*)?$",
              },
              what: {
                type: "string",
                minLength: 1,
                maxLength: 500,
                pattern: "^[^\\u0000-\\u001F\\u007F-\\u009F\\u061C\\u200E\\u200F\\u2028-\\u202E\\u2066-\\u2069]+$",
              },
            },
          },
        ],
      },
    },
    success: {
      type: "array",
      minItems: 1,
      maxItems: 16,
      items: {
        type: "string",
        minLength: 1,
        maxLength: 500,
        pattern: "^[^\\u0000-\\u001F\\u007F-\\u009F\\u061C\\u200E\\u200F\\u2028-\\u202E\\u2066-\\u2069]+$",
      },
    },
    failureModes: {
      type: "array",
      maxItems: 16,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["symptom", "meaning", "next"],
        properties: {
          symptom: {
            type: "string",
            minLength: 1,
            maxLength: 500,
            pattern: "^[^\\u0000-\\u001F\\u007F-\\u009F\\u061C\\u200E\\u200F\\u2028-\\u202E\\u2066-\\u2069]+$",
          },
          meaning: {
            type: "string",
            minLength: 1,
            maxLength: 500,
            pattern: "^[^\\u0000-\\u001F\\u007F-\\u009F\\u061C\\u200E\\u200F\\u2028-\\u202E\\u2066-\\u2069]+$",
          },
          next: {
            type: "string",
            minLength: 1,
            maxLength: 500,
            pattern: "^[^\\u0000-\\u001F\\u007F-\\u009F\\u061C\\u200E\\u200F\\u2028-\\u202E\\u2066-\\u2069]+$",
          },
        },
      },
    },
    reportBack: {
      type: "string",
      minLength: 1,
      maxLength: 500,
      pattern: "^[^\\u0000-\\u001F\\u007F-\\u009F\\u061C\\u200E\\u200F\\u2028-\\u202E\\u2066-\\u2069]+$",
    },
    missing: { type: "array", maxItems: 32, items: { $ref: "urn:factory:human-desk:ObservationDiagnosis:1" } },
    agentReason: {
      type: "string",
      minLength: 1,
      maxLength: 500,
      pattern: "^[^\\u0000-\\u001F\\u007F-\\u009F\\u061C\\u200E\\u200F\\u2028-\\u202E\\u2066-\\u2069]+$",
    },
    agentNotes: {
      type: "string",
      minLength: 1,
      maxLength: 8192,
      pattern: "^[^\\u0000-\\u001F\\u007F-\\u009F\\u061C\\u200E\\u200F\\u2028-\\u202E\\u2066-\\u2069]+$",
    },
  },
};
const pattern84 = new RegExp("^[\\x21-\\x7E](?:[\\x20-\\x7E]{0,2046}[\\x21-\\x7E])?$", "u");
const pattern85 = new RegExp("^https://[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?(?::[0-9]{1,5})?(?:[/?#].*)?$", "u");
const formats20 = req0.uri;
function validate56(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:human-desk:Instructions:1" */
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
    if (data.goal === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "goal" },
        message: "must have required property '" + "goal" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.whyHuman === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "whyHuman" },
        message: "must have required property '" + "whyHuman" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.removal === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "removal" },
        message: "must have required property '" + "removal" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.environment === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "environment" },
        message: "must have required property '" + "environment" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.actions === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "actions" },
        message: "must have required property '" + "actions" + "'",
      };
      if (vErrors === null) {
        vErrors = [err4];
      } else {
        vErrors.push(err4);
      }
      errors++;
    }
    if (data.success === undefined) {
      const err5 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "success" },
        message: "must have required property '" + "success" + "'",
      };
      if (vErrors === null) {
        vErrors = [err5];
      } else {
        vErrors.push(err5);
      }
      errors++;
    }
    if (data.failureModes === undefined) {
      const err6 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "failureModes" },
        message: "must have required property '" + "failureModes" + "'",
      };
      if (vErrors === null) {
        vErrors = [err6];
      } else {
        vErrors.push(err6);
      }
      errors++;
    }
    if (data.reportBack === undefined) {
      const err7 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "reportBack" },
        message: "must have required property '" + "reportBack" + "'",
      };
      if (vErrors === null) {
        vErrors = [err7];
      } else {
        vErrors.push(err7);
      }
      errors++;
    }
    if (data.missing === undefined) {
      const err8 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "missing" },
        message: "must have required property '" + "missing" + "'",
      };
      if (vErrors === null) {
        vErrors = [err8];
      } else {
        vErrors.push(err8);
      }
      errors++;
    }
    if (data.agentReason === undefined) {
      const err9 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "agentReason" },
        message: "must have required property '" + "agentReason" + "'",
      };
      if (vErrors === null) {
        vErrors = [err9];
      } else {
        vErrors.push(err9);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!func13.call(schema123.properties, key0)) {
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
    if (data.preamble !== undefined) {
      let data0 = data.preamble;
      if (typeof data0 === "string") {
        if (func1(data0) > 500) {
          const err11 = {
            instancePath: instancePath + "/preamble",
            schemaPath: "#/properties/preamble/maxLength",
            keyword: "maxLength",
            params: { limit: 500 },
            message: "must NOT have more than 500 characters",
          };
          if (vErrors === null) {
            vErrors = [err11];
          } else {
            vErrors.push(err11);
          }
          errors++;
        }
        if (func1(data0) < 1) {
          const err12 = {
            instancePath: instancePath + "/preamble",
            schemaPath: "#/properties/preamble/minLength",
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
        if (!pattern59.test(data0)) {
          const err13 = {
            instancePath: instancePath + "/preamble",
            schemaPath: "#/properties/preamble/pattern",
            keyword: "pattern",
            params: {
              pattern: "^[^\\u0000-\\u001F\\u007F-\\u009F\\u061C\\u200E\\u200F\\u2028-\\u202E\\u2066-\\u2069]+$",
            },
            message:
              'must match pattern "' +
              "^[^\\u0000-\\u001F\\u007F-\\u009F\\u061C\\u200E\\u200F\\u2028-\\u202E\\u2066-\\u2069]+$" +
              '"',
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
          instancePath: instancePath + "/preamble",
          schemaPath: "#/properties/preamble/type",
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
    if (data.goal !== undefined) {
      let data1 = data.goal;
      if (typeof data1 === "string") {
        if (func1(data1) > 500) {
          const err15 = {
            instancePath: instancePath + "/goal",
            schemaPath: "#/properties/goal/maxLength",
            keyword: "maxLength",
            params: { limit: 500 },
            message: "must NOT have more than 500 characters",
          };
          if (vErrors === null) {
            vErrors = [err15];
          } else {
            vErrors.push(err15);
          }
          errors++;
        }
        if (func1(data1) < 1) {
          const err16 = {
            instancePath: instancePath + "/goal",
            schemaPath: "#/properties/goal/minLength",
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
        if (!pattern59.test(data1)) {
          const err17 = {
            instancePath: instancePath + "/goal",
            schemaPath: "#/properties/goal/pattern",
            keyword: "pattern",
            params: {
              pattern: "^[^\\u0000-\\u001F\\u007F-\\u009F\\u061C\\u200E\\u200F\\u2028-\\u202E\\u2066-\\u2069]+$",
            },
            message:
              'must match pattern "' +
              "^[^\\u0000-\\u001F\\u007F-\\u009F\\u061C\\u200E\\u200F\\u2028-\\u202E\\u2066-\\u2069]+$" +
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
          instancePath: instancePath + "/goal",
          schemaPath: "#/properties/goal/type",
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
    if (data.whyHuman !== undefined) {
      let data2 = data.whyHuman;
      if (typeof data2 === "string") {
        if (func1(data2) > 500) {
          const err19 = {
            instancePath: instancePath + "/whyHuman",
            schemaPath: "#/properties/whyHuman/maxLength",
            keyword: "maxLength",
            params: { limit: 500 },
            message: "must NOT have more than 500 characters",
          };
          if (vErrors === null) {
            vErrors = [err19];
          } else {
            vErrors.push(err19);
          }
          errors++;
        }
        if (func1(data2) < 1) {
          const err20 = {
            instancePath: instancePath + "/whyHuman",
            schemaPath: "#/properties/whyHuman/minLength",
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
        if (!pattern59.test(data2)) {
          const err21 = {
            instancePath: instancePath + "/whyHuman",
            schemaPath: "#/properties/whyHuman/pattern",
            keyword: "pattern",
            params: {
              pattern: "^[^\\u0000-\\u001F\\u007F-\\u009F\\u061C\\u200E\\u200F\\u2028-\\u202E\\u2066-\\u2069]+$",
            },
            message:
              'must match pattern "' +
              "^[^\\u0000-\\u001F\\u007F-\\u009F\\u061C\\u200E\\u200F\\u2028-\\u202E\\u2066-\\u2069]+$" +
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
          instancePath: instancePath + "/whyHuman",
          schemaPath: "#/properties/whyHuman/type",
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
    if (data.removal !== undefined) {
      let data3 = data.removal;
      if (typeof data3 === "string") {
        if (func1(data3) > 500) {
          const err23 = {
            instancePath: instancePath + "/removal",
            schemaPath: "#/properties/removal/maxLength",
            keyword: "maxLength",
            params: { limit: 500 },
            message: "must NOT have more than 500 characters",
          };
          if (vErrors === null) {
            vErrors = [err23];
          } else {
            vErrors.push(err23);
          }
          errors++;
        }
        if (func1(data3) < 1) {
          const err24 = {
            instancePath: instancePath + "/removal",
            schemaPath: "#/properties/removal/minLength",
            keyword: "minLength",
            params: { limit: 1 },
            message: "must NOT have fewer than 1 characters",
          };
          if (vErrors === null) {
            vErrors = [err24];
          } else {
            vErrors.push(err24);
          }
          errors++;
        }
        if (!pattern59.test(data3)) {
          const err25 = {
            instancePath: instancePath + "/removal",
            schemaPath: "#/properties/removal/pattern",
            keyword: "pattern",
            params: {
              pattern: "^[^\\u0000-\\u001F\\u007F-\\u009F\\u061C\\u200E\\u200F\\u2028-\\u202E\\u2066-\\u2069]+$",
            },
            message:
              'must match pattern "' +
              "^[^\\u0000-\\u001F\\u007F-\\u009F\\u061C\\u200E\\u200F\\u2028-\\u202E\\u2066-\\u2069]+$" +
              '"',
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
          instancePath: instancePath + "/removal",
          schemaPath: "#/properties/removal/type",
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
    if (data.environment !== undefined) {
      let data4 = data.environment;
      if (data4 && typeof data4 == "object" && !Array.isArray(data4)) {
        if (data4.kind === undefined) {
          const err27 = {
            instancePath: instancePath + "/environment",
            schemaPath: "#/properties/environment/required",
            keyword: "required",
            params: { missingProperty: "kind" },
            message: "must have required property '" + "kind" + "'",
          };
          if (vErrors === null) {
            vErrors = [err27];
          } else {
            vErrors.push(err27);
          }
          errors++;
        }
        for (const key1 in data4) {
          if (!(key1 === "kind" || key1 === "workingDirectory")) {
            const err28 = {
              instancePath: instancePath + "/environment",
              schemaPath: "#/properties/environment/additionalProperties",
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
        if (data4.kind !== undefined) {
          let data5 = data4.kind;
          if (typeof data5 !== "string") {
            const err29 = {
              instancePath: instancePath + "/environment/kind",
              schemaPath: "#/properties/environment/properties/kind/type",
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
          if (!(data5 === "host_terminal" || data5 === "browser" || data5 === "both")) {
            const err30 = {
              instancePath: instancePath + "/environment/kind",
              schemaPath: "#/properties/environment/properties/kind/enum",
              keyword: "enum",
              params: { allowedValues: schema123.properties.environment.properties.kind.enum },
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
        if (data4.workingDirectory !== undefined) {
          let data6 = data4.workingDirectory;
          if (typeof data6 === "string") {
            if (func1(data6) > 512) {
              const err31 = {
                instancePath: instancePath + "/environment/workingDirectory",
                schemaPath: "#/properties/environment/properties/workingDirectory/maxLength",
                keyword: "maxLength",
                params: { limit: 512 },
                message: "must NOT have more than 512 characters",
              };
              if (vErrors === null) {
                vErrors = [err31];
              } else {
                vErrors.push(err31);
              }
              errors++;
            }
            if (func1(data6) < 1) {
              const err32 = {
                instancePath: instancePath + "/environment/workingDirectory",
                schemaPath: "#/properties/environment/properties/workingDirectory/minLength",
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
            if (!pattern59.test(data6)) {
              const err33 = {
                instancePath: instancePath + "/environment/workingDirectory",
                schemaPath: "#/properties/environment/properties/workingDirectory/pattern",
                keyword: "pattern",
                params: {
                  pattern: "^[^\\u0000-\\u001F\\u007F-\\u009F\\u061C\\u200E\\u200F\\u2028-\\u202E\\u2066-\\u2069]+$",
                },
                message:
                  'must match pattern "' +
                  "^[^\\u0000-\\u001F\\u007F-\\u009F\\u061C\\u200E\\u200F\\u2028-\\u202E\\u2066-\\u2069]+$" +
                  '"',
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
              instancePath: instancePath + "/environment/workingDirectory",
              schemaPath: "#/properties/environment/properties/workingDirectory/type",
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
          instancePath: instancePath + "/environment",
          schemaPath: "#/properties/environment/type",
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
    if (data.actions !== undefined) {
      let data7 = data.actions;
      if (Array.isArray(data7)) {
        if (data7.length > 32) {
          const err36 = {
            instancePath: instancePath + "/actions",
            schemaPath: "#/properties/actions/maxItems",
            keyword: "maxItems",
            params: { limit: 32 },
            message: "must NOT have more than 32 items",
          };
          if (vErrors === null) {
            vErrors = [err36];
          } else {
            vErrors.push(err36);
          }
          errors++;
        }
        if (data7.length < 1) {
          const err37 = {
            instancePath: instancePath + "/actions",
            schemaPath: "#/properties/actions/minItems",
            keyword: "minItems",
            params: { limit: 1 },
            message: "must NOT have fewer than 1 items",
          };
          if (vErrors === null) {
            vErrors = [err37];
          } else {
            vErrors.push(err37);
          }
          errors++;
        }
        const len0 = data7.length;
        for (let i0 = 0; i0 < len0; i0++) {
          let data8 = data7[i0];
          if (data8 && typeof data8 == "object" && !Array.isArray(data8)) {
            const tag0 = data8.variant;
            if (typeof tag0 == "string") {
              if (tag0 === "command") {
                if (data8 && typeof data8 == "object" && !Array.isArray(data8)) {
                  if (data8.variant === undefined) {
                    const err38 = {
                      instancePath: instancePath + "/actions/" + i0,
                      schemaPath: "#/properties/actions/items/oneOf/0/required",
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
                  if (data8.text === undefined) {
                    const err39 = {
                      instancePath: instancePath + "/actions/" + i0,
                      schemaPath: "#/properties/actions/items/oneOf/0/required",
                      keyword: "required",
                      params: { missingProperty: "text" },
                      message: "must have required property '" + "text" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err39];
                    } else {
                      vErrors.push(err39);
                    }
                    errors++;
                  }
                  for (const key2 in data8) {
                    if (!(key2 === "variant" || key2 === "text")) {
                      const err40 = {
                        instancePath: instancePath + "/actions/" + i0,
                        schemaPath: "#/properties/actions/items/oneOf/0/additionalProperties",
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
                  if (data8.variant !== undefined) {
                    if ("command" !== data8.variant) {
                      const err41 = {
                        instancePath: instancePath + "/actions/" + i0 + "/variant",
                        schemaPath: "#/properties/actions/items/oneOf/0/properties/variant/const",
                        keyword: "const",
                        params: { allowedValue: "command" },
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
                  if (data8.text !== undefined) {
                    let data10 = data8.text;
                    if (typeof data10 === "string") {
                      if (func1(data10) > 2048) {
                        const err42 = {
                          instancePath: instancePath + "/actions/" + i0 + "/text",
                          schemaPath: "#/properties/actions/items/oneOf/0/properties/text/maxLength",
                          keyword: "maxLength",
                          params: { limit: 2048 },
                          message: "must NOT have more than 2048 characters",
                        };
                        if (vErrors === null) {
                          vErrors = [err42];
                        } else {
                          vErrors.push(err42);
                        }
                        errors++;
                      }
                      if (func1(data10) < 1) {
                        const err43 = {
                          instancePath: instancePath + "/actions/" + i0 + "/text",
                          schemaPath: "#/properties/actions/items/oneOf/0/properties/text/minLength",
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
                      if (!pattern84.test(data10)) {
                        const err44 = {
                          instancePath: instancePath + "/actions/" + i0 + "/text",
                          schemaPath: "#/properties/actions/items/oneOf/0/properties/text/pattern",
                          keyword: "pattern",
                          params: { pattern: "^[\\x21-\\x7E](?:[\\x20-\\x7E]{0,2046}[\\x21-\\x7E])?$" },
                          message:
                            'must match pattern "' + "^[\\x21-\\x7E](?:[\\x20-\\x7E]{0,2046}[\\x21-\\x7E])?$" + '"',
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
                        instancePath: instancePath + "/actions/" + i0 + "/text",
                        schemaPath: "#/properties/actions/items/oneOf/0/properties/text/type",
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
                    instancePath: instancePath + "/actions/" + i0,
                    schemaPath: "#/properties/actions/items/oneOf/0/type",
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
                var props0 = true;
              } else if (tag0 === "visit") {
                if (data8 && typeof data8 == "object" && !Array.isArray(data8)) {
                  if (data8.variant === undefined) {
                    const err47 = {
                      instancePath: instancePath + "/actions/" + i0,
                      schemaPath: "#/properties/actions/items/oneOf/1/required",
                      keyword: "required",
                      params: { missingProperty: "variant" },
                      message: "must have required property '" + "variant" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err47];
                    } else {
                      vErrors.push(err47);
                    }
                    errors++;
                  }
                  if (data8.url === undefined) {
                    const err48 = {
                      instancePath: instancePath + "/actions/" + i0,
                      schemaPath: "#/properties/actions/items/oneOf/1/required",
                      keyword: "required",
                      params: { missingProperty: "url" },
                      message: "must have required property '" + "url" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err48];
                    } else {
                      vErrors.push(err48);
                    }
                    errors++;
                  }
                  if (data8.what === undefined) {
                    const err49 = {
                      instancePath: instancePath + "/actions/" + i0,
                      schemaPath: "#/properties/actions/items/oneOf/1/required",
                      keyword: "required",
                      params: { missingProperty: "what" },
                      message: "must have required property '" + "what" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err49];
                    } else {
                      vErrors.push(err49);
                    }
                    errors++;
                  }
                  for (const key3 in data8) {
                    if (!(key3 === "variant" || key3 === "url" || key3 === "what")) {
                      const err50 = {
                        instancePath: instancePath + "/actions/" + i0,
                        schemaPath: "#/properties/actions/items/oneOf/1/additionalProperties",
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
                  if (data8.variant !== undefined) {
                    if ("visit" !== data8.variant) {
                      const err51 = {
                        instancePath: instancePath + "/actions/" + i0 + "/variant",
                        schemaPath: "#/properties/actions/items/oneOf/1/properties/variant/const",
                        keyword: "const",
                        params: { allowedValue: "visit" },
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
                  if (data8.url !== undefined) {
                    let data12 = data8.url;
                    if (typeof data12 === "string") {
                      if (func1(data12) > 2048) {
                        const err52 = {
                          instancePath: instancePath + "/actions/" + i0 + "/url",
                          schemaPath: "#/properties/actions/items/oneOf/1/properties/url/maxLength",
                          keyword: "maxLength",
                          params: { limit: 2048 },
                          message: "must NOT have more than 2048 characters",
                        };
                        if (vErrors === null) {
                          vErrors = [err52];
                        } else {
                          vErrors.push(err52);
                        }
                        errors++;
                      }
                      if (!pattern85.test(data12)) {
                        const err53 = {
                          instancePath: instancePath + "/actions/" + i0 + "/url",
                          schemaPath: "#/properties/actions/items/oneOf/1/properties/url/pattern",
                          keyword: "pattern",
                          params: {
                            pattern: "^https://[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?(?::[0-9]{1,5})?(?:[/?#].*)?$",
                          },
                          message:
                            'must match pattern "' +
                            "^https://[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?(?::[0-9]{1,5})?(?:[/?#].*)?$" +
                            '"',
                        };
                        if (vErrors === null) {
                          vErrors = [err53];
                        } else {
                          vErrors.push(err53);
                        }
                        errors++;
                      }
                      if (!formats20(data12)) {
                        const err54 = {
                          instancePath: instancePath + "/actions/" + i0 + "/url",
                          schemaPath: "#/properties/actions/items/oneOf/1/properties/url/format",
                          keyword: "format",
                          params: { format: "uri" },
                          message: 'must match format "' + "uri" + '"',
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
                        instancePath: instancePath + "/actions/" + i0 + "/url",
                        schemaPath: "#/properties/actions/items/oneOf/1/properties/url/type",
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
                  if (data8.what !== undefined) {
                    let data13 = data8.what;
                    if (typeof data13 === "string") {
                      if (func1(data13) > 500) {
                        const err56 = {
                          instancePath: instancePath + "/actions/" + i0 + "/what",
                          schemaPath: "#/properties/actions/items/oneOf/1/properties/what/maxLength",
                          keyword: "maxLength",
                          params: { limit: 500 },
                          message: "must NOT have more than 500 characters",
                        };
                        if (vErrors === null) {
                          vErrors = [err56];
                        } else {
                          vErrors.push(err56);
                        }
                        errors++;
                      }
                      if (func1(data13) < 1) {
                        const err57 = {
                          instancePath: instancePath + "/actions/" + i0 + "/what",
                          schemaPath: "#/properties/actions/items/oneOf/1/properties/what/minLength",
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
                      if (!pattern59.test(data13)) {
                        const err58 = {
                          instancePath: instancePath + "/actions/" + i0 + "/what",
                          schemaPath: "#/properties/actions/items/oneOf/1/properties/what/pattern",
                          keyword: "pattern",
                          params: {
                            pattern:
                              "^[^\\u0000-\\u001F\\u007F-\\u009F\\u061C\\u200E\\u200F\\u2028-\\u202E\\u2066-\\u2069]+$",
                          },
                          message:
                            'must match pattern "' +
                            "^[^\\u0000-\\u001F\\u007F-\\u009F\\u061C\\u200E\\u200F\\u2028-\\u202E\\u2066-\\u2069]+$" +
                            '"',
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
                        instancePath: instancePath + "/actions/" + i0 + "/what",
                        schemaPath: "#/properties/actions/items/oneOf/1/properties/what/type",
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
                    instancePath: instancePath + "/actions/" + i0,
                    schemaPath: "#/properties/actions/items/oneOf/1/type",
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
              } else {
                const err61 = {
                  instancePath: instancePath + "/actions/" + i0,
                  schemaPath: "#/properties/actions/items/discriminator",
                  keyword: "discriminator",
                  params: { error: "mapping", tag: "variant", tagValue: tag0 },
                  message: 'value of tag "variant" must be in oneOf',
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
                instancePath: instancePath + "/actions/" + i0,
                schemaPath: "#/properties/actions/items/discriminator",
                keyword: "discriminator",
                params: { error: "tag", tag: "variant", tagValue: tag0 },
                message: 'tag "variant" must be string',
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
              instancePath: instancePath + "/actions/" + i0,
              schemaPath: "#/properties/actions/items/type",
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
      } else {
        const err64 = {
          instancePath: instancePath + "/actions",
          schemaPath: "#/properties/actions/type",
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
    if (data.success !== undefined) {
      let data14 = data.success;
      if (Array.isArray(data14)) {
        if (data14.length > 16) {
          const err65 = {
            instancePath: instancePath + "/success",
            schemaPath: "#/properties/success/maxItems",
            keyword: "maxItems",
            params: { limit: 16 },
            message: "must NOT have more than 16 items",
          };
          if (vErrors === null) {
            vErrors = [err65];
          } else {
            vErrors.push(err65);
          }
          errors++;
        }
        if (data14.length < 1) {
          const err66 = {
            instancePath: instancePath + "/success",
            schemaPath: "#/properties/success/minItems",
            keyword: "minItems",
            params: { limit: 1 },
            message: "must NOT have fewer than 1 items",
          };
          if (vErrors === null) {
            vErrors = [err66];
          } else {
            vErrors.push(err66);
          }
          errors++;
        }
        const len1 = data14.length;
        for (let i1 = 0; i1 < len1; i1++) {
          let data15 = data14[i1];
          if (typeof data15 === "string") {
            if (func1(data15) > 500) {
              const err67 = {
                instancePath: instancePath + "/success/" + i1,
                schemaPath: "#/properties/success/items/maxLength",
                keyword: "maxLength",
                params: { limit: 500 },
                message: "must NOT have more than 500 characters",
              };
              if (vErrors === null) {
                vErrors = [err67];
              } else {
                vErrors.push(err67);
              }
              errors++;
            }
            if (func1(data15) < 1) {
              const err68 = {
                instancePath: instancePath + "/success/" + i1,
                schemaPath: "#/properties/success/items/minLength",
                keyword: "minLength",
                params: { limit: 1 },
                message: "must NOT have fewer than 1 characters",
              };
              if (vErrors === null) {
                vErrors = [err68];
              } else {
                vErrors.push(err68);
              }
              errors++;
            }
            if (!pattern59.test(data15)) {
              const err69 = {
                instancePath: instancePath + "/success/" + i1,
                schemaPath: "#/properties/success/items/pattern",
                keyword: "pattern",
                params: {
                  pattern: "^[^\\u0000-\\u001F\\u007F-\\u009F\\u061C\\u200E\\u200F\\u2028-\\u202E\\u2066-\\u2069]+$",
                },
                message:
                  'must match pattern "' +
                  "^[^\\u0000-\\u001F\\u007F-\\u009F\\u061C\\u200E\\u200F\\u2028-\\u202E\\u2066-\\u2069]+$" +
                  '"',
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
              instancePath: instancePath + "/success/" + i1,
              schemaPath: "#/properties/success/items/type",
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
      } else {
        const err71 = {
          instancePath: instancePath + "/success",
          schemaPath: "#/properties/success/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err71];
        } else {
          vErrors.push(err71);
        }
        errors++;
      }
    }
    if (data.failureModes !== undefined) {
      let data16 = data.failureModes;
      if (Array.isArray(data16)) {
        if (data16.length > 16) {
          const err72 = {
            instancePath: instancePath + "/failureModes",
            schemaPath: "#/properties/failureModes/maxItems",
            keyword: "maxItems",
            params: { limit: 16 },
            message: "must NOT have more than 16 items",
          };
          if (vErrors === null) {
            vErrors = [err72];
          } else {
            vErrors.push(err72);
          }
          errors++;
        }
        const len2 = data16.length;
        for (let i2 = 0; i2 < len2; i2++) {
          let data17 = data16[i2];
          if (data17 && typeof data17 == "object" && !Array.isArray(data17)) {
            if (data17.symptom === undefined) {
              const err73 = {
                instancePath: instancePath + "/failureModes/" + i2,
                schemaPath: "#/properties/failureModes/items/required",
                keyword: "required",
                params: { missingProperty: "symptom" },
                message: "must have required property '" + "symptom" + "'",
              };
              if (vErrors === null) {
                vErrors = [err73];
              } else {
                vErrors.push(err73);
              }
              errors++;
            }
            if (data17.meaning === undefined) {
              const err74 = {
                instancePath: instancePath + "/failureModes/" + i2,
                schemaPath: "#/properties/failureModes/items/required",
                keyword: "required",
                params: { missingProperty: "meaning" },
                message: "must have required property '" + "meaning" + "'",
              };
              if (vErrors === null) {
                vErrors = [err74];
              } else {
                vErrors.push(err74);
              }
              errors++;
            }
            if (data17.next === undefined) {
              const err75 = {
                instancePath: instancePath + "/failureModes/" + i2,
                schemaPath: "#/properties/failureModes/items/required",
                keyword: "required",
                params: { missingProperty: "next" },
                message: "must have required property '" + "next" + "'",
              };
              if (vErrors === null) {
                vErrors = [err75];
              } else {
                vErrors.push(err75);
              }
              errors++;
            }
            for (const key4 in data17) {
              if (!(key4 === "symptom" || key4 === "meaning" || key4 === "next")) {
                const err76 = {
                  instancePath: instancePath + "/failureModes/" + i2,
                  schemaPath: "#/properties/failureModes/items/additionalProperties",
                  keyword: "additionalProperties",
                  params: { additionalProperty: key4 },
                  message: "must NOT have additional properties",
                };
                if (vErrors === null) {
                  vErrors = [err76];
                } else {
                  vErrors.push(err76);
                }
                errors++;
              }
            }
            if (data17.symptom !== undefined) {
              let data18 = data17.symptom;
              if (typeof data18 === "string") {
                if (func1(data18) > 500) {
                  const err77 = {
                    instancePath: instancePath + "/failureModes/" + i2 + "/symptom",
                    schemaPath: "#/properties/failureModes/items/properties/symptom/maxLength",
                    keyword: "maxLength",
                    params: { limit: 500 },
                    message: "must NOT have more than 500 characters",
                  };
                  if (vErrors === null) {
                    vErrors = [err77];
                  } else {
                    vErrors.push(err77);
                  }
                  errors++;
                }
                if (func1(data18) < 1) {
                  const err78 = {
                    instancePath: instancePath + "/failureModes/" + i2 + "/symptom",
                    schemaPath: "#/properties/failureModes/items/properties/symptom/minLength",
                    keyword: "minLength",
                    params: { limit: 1 },
                    message: "must NOT have fewer than 1 characters",
                  };
                  if (vErrors === null) {
                    vErrors = [err78];
                  } else {
                    vErrors.push(err78);
                  }
                  errors++;
                }
                if (!pattern59.test(data18)) {
                  const err79 = {
                    instancePath: instancePath + "/failureModes/" + i2 + "/symptom",
                    schemaPath: "#/properties/failureModes/items/properties/symptom/pattern",
                    keyword: "pattern",
                    params: {
                      pattern:
                        "^[^\\u0000-\\u001F\\u007F-\\u009F\\u061C\\u200E\\u200F\\u2028-\\u202E\\u2066-\\u2069]+$",
                    },
                    message:
                      'must match pattern "' +
                      "^[^\\u0000-\\u001F\\u007F-\\u009F\\u061C\\u200E\\u200F\\u2028-\\u202E\\u2066-\\u2069]+$" +
                      '"',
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
                  instancePath: instancePath + "/failureModes/" + i2 + "/symptom",
                  schemaPath: "#/properties/failureModes/items/properties/symptom/type",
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
            if (data17.meaning !== undefined) {
              let data19 = data17.meaning;
              if (typeof data19 === "string") {
                if (func1(data19) > 500) {
                  const err81 = {
                    instancePath: instancePath + "/failureModes/" + i2 + "/meaning",
                    schemaPath: "#/properties/failureModes/items/properties/meaning/maxLength",
                    keyword: "maxLength",
                    params: { limit: 500 },
                    message: "must NOT have more than 500 characters",
                  };
                  if (vErrors === null) {
                    vErrors = [err81];
                  } else {
                    vErrors.push(err81);
                  }
                  errors++;
                }
                if (func1(data19) < 1) {
                  const err82 = {
                    instancePath: instancePath + "/failureModes/" + i2 + "/meaning",
                    schemaPath: "#/properties/failureModes/items/properties/meaning/minLength",
                    keyword: "minLength",
                    params: { limit: 1 },
                    message: "must NOT have fewer than 1 characters",
                  };
                  if (vErrors === null) {
                    vErrors = [err82];
                  } else {
                    vErrors.push(err82);
                  }
                  errors++;
                }
                if (!pattern59.test(data19)) {
                  const err83 = {
                    instancePath: instancePath + "/failureModes/" + i2 + "/meaning",
                    schemaPath: "#/properties/failureModes/items/properties/meaning/pattern",
                    keyword: "pattern",
                    params: {
                      pattern:
                        "^[^\\u0000-\\u001F\\u007F-\\u009F\\u061C\\u200E\\u200F\\u2028-\\u202E\\u2066-\\u2069]+$",
                    },
                    message:
                      'must match pattern "' +
                      "^[^\\u0000-\\u001F\\u007F-\\u009F\\u061C\\u200E\\u200F\\u2028-\\u202E\\u2066-\\u2069]+$" +
                      '"',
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
                  instancePath: instancePath + "/failureModes/" + i2 + "/meaning",
                  schemaPath: "#/properties/failureModes/items/properties/meaning/type",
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
            if (data17.next !== undefined) {
              let data20 = data17.next;
              if (typeof data20 === "string") {
                if (func1(data20) > 500) {
                  const err85 = {
                    instancePath: instancePath + "/failureModes/" + i2 + "/next",
                    schemaPath: "#/properties/failureModes/items/properties/next/maxLength",
                    keyword: "maxLength",
                    params: { limit: 500 },
                    message: "must NOT have more than 500 characters",
                  };
                  if (vErrors === null) {
                    vErrors = [err85];
                  } else {
                    vErrors.push(err85);
                  }
                  errors++;
                }
                if (func1(data20) < 1) {
                  const err86 = {
                    instancePath: instancePath + "/failureModes/" + i2 + "/next",
                    schemaPath: "#/properties/failureModes/items/properties/next/minLength",
                    keyword: "minLength",
                    params: { limit: 1 },
                    message: "must NOT have fewer than 1 characters",
                  };
                  if (vErrors === null) {
                    vErrors = [err86];
                  } else {
                    vErrors.push(err86);
                  }
                  errors++;
                }
                if (!pattern59.test(data20)) {
                  const err87 = {
                    instancePath: instancePath + "/failureModes/" + i2 + "/next",
                    schemaPath: "#/properties/failureModes/items/properties/next/pattern",
                    keyword: "pattern",
                    params: {
                      pattern:
                        "^[^\\u0000-\\u001F\\u007F-\\u009F\\u061C\\u200E\\u200F\\u2028-\\u202E\\u2066-\\u2069]+$",
                    },
                    message:
                      'must match pattern "' +
                      "^[^\\u0000-\\u001F\\u007F-\\u009F\\u061C\\u200E\\u200F\\u2028-\\u202E\\u2066-\\u2069]+$" +
                      '"',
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
                  instancePath: instancePath + "/failureModes/" + i2 + "/next",
                  schemaPath: "#/properties/failureModes/items/properties/next/type",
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
              instancePath: instancePath + "/failureModes/" + i2,
              schemaPath: "#/properties/failureModes/items/type",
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
        }
      } else {
        const err90 = {
          instancePath: instancePath + "/failureModes",
          schemaPath: "#/properties/failureModes/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err90];
        } else {
          vErrors.push(err90);
        }
        errors++;
      }
    }
    if (data.reportBack !== undefined) {
      let data21 = data.reportBack;
      if (typeof data21 === "string") {
        if (func1(data21) > 500) {
          const err91 = {
            instancePath: instancePath + "/reportBack",
            schemaPath: "#/properties/reportBack/maxLength",
            keyword: "maxLength",
            params: { limit: 500 },
            message: "must NOT have more than 500 characters",
          };
          if (vErrors === null) {
            vErrors = [err91];
          } else {
            vErrors.push(err91);
          }
          errors++;
        }
        if (func1(data21) < 1) {
          const err92 = {
            instancePath: instancePath + "/reportBack",
            schemaPath: "#/properties/reportBack/minLength",
            keyword: "minLength",
            params: { limit: 1 },
            message: "must NOT have fewer than 1 characters",
          };
          if (vErrors === null) {
            vErrors = [err92];
          } else {
            vErrors.push(err92);
          }
          errors++;
        }
        if (!pattern59.test(data21)) {
          const err93 = {
            instancePath: instancePath + "/reportBack",
            schemaPath: "#/properties/reportBack/pattern",
            keyword: "pattern",
            params: {
              pattern: "^[^\\u0000-\\u001F\\u007F-\\u009F\\u061C\\u200E\\u200F\\u2028-\\u202E\\u2066-\\u2069]+$",
            },
            message:
              'must match pattern "' +
              "^[^\\u0000-\\u001F\\u007F-\\u009F\\u061C\\u200E\\u200F\\u2028-\\u202E\\u2066-\\u2069]+$" +
              '"',
          };
          if (vErrors === null) {
            vErrors = [err93];
          } else {
            vErrors.push(err93);
          }
          errors++;
        }
      } else {
        const err94 = {
          instancePath: instancePath + "/reportBack",
          schemaPath: "#/properties/reportBack/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err94];
        } else {
          vErrors.push(err94);
        }
        errors++;
      }
    }
    if (data.missing !== undefined) {
      let data22 = data.missing;
      if (Array.isArray(data22)) {
        if (data22.length > 32) {
          const err95 = {
            instancePath: instancePath + "/missing",
            schemaPath: "#/properties/missing/maxItems",
            keyword: "maxItems",
            params: { limit: 32 },
            message: "must NOT have more than 32 items",
          };
          if (vErrors === null) {
            vErrors = [err95];
          } else {
            vErrors.push(err95);
          }
          errors++;
        }
        const len3 = data22.length;
        for (let i3 = 0; i3 < len3; i3++) {
          let data23 = data22[i3];
          if (data23 && typeof data23 == "object" && !Array.isArray(data23)) {
            if (data23.code === undefined) {
              const err96 = {
                instancePath: instancePath + "/missing/" + i3,
                schemaPath: "urn:factory:human-desk:ObservationDiagnosis:1/required",
                keyword: "required",
                params: { missingProperty: "code" },
                message: "must have required property '" + "code" + "'",
              };
              if (vErrors === null) {
                vErrors = [err96];
              } else {
                vErrors.push(err96);
              }
              errors++;
            }
            for (const key5 in data23) {
              if (!(key5 === "code" || key5 === "target")) {
                const err97 = {
                  instancePath: instancePath + "/missing/" + i3,
                  schemaPath: "urn:factory:human-desk:ObservationDiagnosis:1/additionalProperties",
                  keyword: "additionalProperties",
                  params: { additionalProperty: key5 },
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
            if (data23.code !== undefined) {
              let data24 = data23.code;
              if (typeof data24 !== "string") {
                const err98 = {
                  instancePath: instancePath + "/missing/" + i3 + "/code",
                  schemaPath: "urn:factory:human-desk:ObservationDiagnosis:1/properties/code/type",
                  keyword: "type",
                  params: { type: "string" },
                  message: "must be string",
                };
                if (vErrors === null) {
                  vErrors = [err98];
                } else {
                  vErrors.push(err98);
                }
                errors++;
              }
              if (
                !(
                  data24 === "missing_binding" ||
                  data24 === "binding_unverified" ||
                  data24 === "binding_failing" ||
                  data24 === "credential_not_updated" ||
                  data24 === "previous_value_still_valid" ||
                  data24 === "invalid_private_key" ||
                  data24 === "app_credentials_invalid" ||
                  data24 === "installation_not_found" ||
                  data24 === "installation_suspended" ||
                  data24 === "missing_permission" ||
                  data24 === "excessive_permission" ||
                  data24 === "repository_not_accessible" ||
                  data24 === "poc_protection_not_enforced" ||
                  data24 === "oauth_token_rejected" ||
                  data24 === "organization_mismatch" ||
                  data24 === "team_not_accessible" ||
                  data24 === "health_check_failed"
                )
              ) {
                const err99 = {
                  instancePath: instancePath + "/missing/" + i3 + "/code",
                  schemaPath: "urn:factory:human-desk:ObservationDiagnosis:1/properties/code/enum",
                  keyword: "enum",
                  params: { allowedValues: schema49.properties.code.enum },
                  message: "must be equal to one of the allowed values",
                };
                if (vErrors === null) {
                  vErrors = [err99];
                } else {
                  vErrors.push(err99);
                }
                errors++;
              }
            }
            if (data23.target !== undefined) {
              let data25 = data23.target;
              if (typeof data25 === "string") {
                if (!pattern20.test(data25)) {
                  const err100 = {
                    instancePath: instancePath + "/missing/" + i3 + "/target",
                    schemaPath: "urn:factory:human-desk:ObservationDiagnosis:1/properties/target/pattern",
                    keyword: "pattern",
                    params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$" },
                    message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$" + '"',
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
                  instancePath: instancePath + "/missing/" + i3 + "/target",
                  schemaPath: "urn:factory:human-desk:ObservationDiagnosis:1/properties/target/type",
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
              instancePath: instancePath + "/missing/" + i3,
              schemaPath: "urn:factory:human-desk:ObservationDiagnosis:1/type",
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
          instancePath: instancePath + "/missing",
          schemaPath: "#/properties/missing/type",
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
    if (data.agentReason !== undefined) {
      let data26 = data.agentReason;
      if (typeof data26 === "string") {
        if (func1(data26) > 500) {
          const err104 = {
            instancePath: instancePath + "/agentReason",
            schemaPath: "#/properties/agentReason/maxLength",
            keyword: "maxLength",
            params: { limit: 500 },
            message: "must NOT have more than 500 characters",
          };
          if (vErrors === null) {
            vErrors = [err104];
          } else {
            vErrors.push(err104);
          }
          errors++;
        }
        if (func1(data26) < 1) {
          const err105 = {
            instancePath: instancePath + "/agentReason",
            schemaPath: "#/properties/agentReason/minLength",
            keyword: "minLength",
            params: { limit: 1 },
            message: "must NOT have fewer than 1 characters",
          };
          if (vErrors === null) {
            vErrors = [err105];
          } else {
            vErrors.push(err105);
          }
          errors++;
        }
        if (!pattern59.test(data26)) {
          const err106 = {
            instancePath: instancePath + "/agentReason",
            schemaPath: "#/properties/agentReason/pattern",
            keyword: "pattern",
            params: {
              pattern: "^[^\\u0000-\\u001F\\u007F-\\u009F\\u061C\\u200E\\u200F\\u2028-\\u202E\\u2066-\\u2069]+$",
            },
            message:
              'must match pattern "' +
              "^[^\\u0000-\\u001F\\u007F-\\u009F\\u061C\\u200E\\u200F\\u2028-\\u202E\\u2066-\\u2069]+$" +
              '"',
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
          instancePath: instancePath + "/agentReason",
          schemaPath: "#/properties/agentReason/type",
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
    if (data.agentNotes !== undefined) {
      let data27 = data.agentNotes;
      if (typeof data27 === "string") {
        if (func1(data27) > 8192) {
          const err108 = {
            instancePath: instancePath + "/agentNotes",
            schemaPath: "#/properties/agentNotes/maxLength",
            keyword: "maxLength",
            params: { limit: 8192 },
            message: "must NOT have more than 8192 characters",
          };
          if (vErrors === null) {
            vErrors = [err108];
          } else {
            vErrors.push(err108);
          }
          errors++;
        }
        if (func1(data27) < 1) {
          const err109 = {
            instancePath: instancePath + "/agentNotes",
            schemaPath: "#/properties/agentNotes/minLength",
            keyword: "minLength",
            params: { limit: 1 },
            message: "must NOT have fewer than 1 characters",
          };
          if (vErrors === null) {
            vErrors = [err109];
          } else {
            vErrors.push(err109);
          }
          errors++;
        }
        if (!pattern59.test(data27)) {
          const err110 = {
            instancePath: instancePath + "/agentNotes",
            schemaPath: "#/properties/agentNotes/pattern",
            keyword: "pattern",
            params: {
              pattern: "^[^\\u0000-\\u001F\\u007F-\\u009F\\u061C\\u200E\\u200F\\u2028-\\u202E\\u2066-\\u2069]+$",
            },
            message:
              'must match pattern "' +
              "^[^\\u0000-\\u001F\\u007F-\\u009F\\u061C\\u200E\\u200F\\u2028-\\u202E\\u2066-\\u2069]+$" +
              '"',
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
          instancePath: instancePath + "/agentNotes",
          schemaPath: "#/properties/agentNotes/type",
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
  } else {
    const err112 = {
      instancePath,
      schemaPath: "#/type",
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
  validate56.errors = vErrors;
  return errors === 0;
}
validate56.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
function validate52(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:human-desk:HumanStepView:1" */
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
    if (data.stepId === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "stepId" },
        message: "must have required property '" + "stepId" + "'",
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
    if (data.recipe === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "recipe" },
        message: "must have required property '" + "recipe" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.assignee === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "assignee" },
        message: "must have required property '" + "assignee" + "'",
      };
      if (vErrors === null) {
        vErrors = [err4];
      } else {
        vErrors.push(err4);
      }
      errors++;
    }
    if (data.reports === undefined) {
      const err5 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "reports" },
        message: "must have required property '" + "reports" + "'",
      };
      if (vErrors === null) {
        vErrors = [err5];
      } else {
        vErrors.push(err5);
      }
      errors++;
    }
    if (data.waiters === undefined) {
      const err6 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "waiters" },
        message: "must have required property '" + "waiters" + "'",
      };
      if (vErrors === null) {
        vErrors = [err6];
      } else {
        vErrors.push(err6);
      }
      errors++;
    }
    if (data.createdAt === undefined) {
      const err7 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "createdAt" },
        message: "must have required property '" + "createdAt" + "'",
      };
      if (vErrors === null) {
        vErrors = [err7];
      } else {
        vErrors.push(err7);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!func13.call(schema115.properties, key0)) {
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
    if (data.stepId !== undefined) {
      let data0 = data.stepId;
      if (typeof data0 === "string") {
        if (!pattern4.test(data0)) {
          const err9 = {
            instancePath: instancePath + "/stepId",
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
          instancePath: instancePath + "/stepId",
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
    if (data.state !== undefined) {
      let data2 = data.state;
      if (typeof data2 !== "string") {
        const err13 = {
          instancePath: instancePath + "/state",
          schemaPath: "#/properties/state/type",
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
          data2 === "preparing" ||
          data2 === "with_human" ||
          data2 === "reported" ||
          data2 === "verifying" ||
          data2 === "done" ||
          data2 === "cancelled"
        )
      ) {
        const err14 = {
          instancePath: instancePath + "/state",
          schemaPath: "#/properties/state/enum",
          keyword: "enum",
          params: { allowedValues: schema115.properties.state.enum },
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
    if (data.recipe !== undefined) {
      if (
        !validate36(data.recipe, {
          instancePath: instancePath + "/recipe",
          parentData: data,
          parentDataProperty: "recipe",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate36.errors : vErrors.concat(validate36.errors);
        errors = vErrors.length;
      }
    }
    if (data.assignee !== undefined) {
      if (
        !validate54(data.assignee, {
          instancePath: instancePath + "/assignee",
          parentData: data,
          parentDataProperty: "assignee",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate54.errors : vErrors.concat(validate54.errors);
        errors = vErrors.length;
      }
    }
    if (data.instructions !== undefined) {
      if (
        !validate56(data.instructions, {
          instancePath: instancePath + "/instructions",
          parentData: data,
          parentDataProperty: "instructions",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate56.errors : vErrors.concat(validate56.errors);
        errors = vErrors.length;
      }
    }
    if (data.reports !== undefined) {
      let data6 = data.reports;
      if (data6 && typeof data6 == "object" && !Array.isArray(data6)) {
        if (data6.items === undefined) {
          const err15 = {
            instancePath: instancePath + "/reports",
            schemaPath: "#/properties/reports/required",
            keyword: "required",
            params: { missingProperty: "items" },
            message: "must have required property '" + "items" + "'",
          };
          if (vErrors === null) {
            vErrors = [err15];
          } else {
            vErrors.push(err15);
          }
          errors++;
        }
        for (const key1 in data6) {
          if (!(key1 === "items" || key1 === "nextCursor")) {
            const err16 = {
              instancePath: instancePath + "/reports",
              schemaPath: "#/properties/reports/additionalProperties",
              keyword: "additionalProperties",
              params: { additionalProperty: key1 },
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
        if (data6.items !== undefined) {
          let data7 = data6.items;
          if (Array.isArray(data7)) {
            if (data7.length > 100) {
              const err17 = {
                instancePath: instancePath + "/reports/items",
                schemaPath: "#/properties/reports/properties/items/maxItems",
                keyword: "maxItems",
                params: { limit: 100 },
                message: "must NOT have more than 100 items",
              };
              if (vErrors === null) {
                vErrors = [err17];
              } else {
                vErrors.push(err17);
              }
              errors++;
            }
            const len0 = data7.length;
            for (let i0 = 0; i0 < len0; i0++) {
              let data8 = data7[i0];
              if (data8 && typeof data8 == "object" && !Array.isArray(data8)) {
                if (data8.reportId === undefined) {
                  const err18 = {
                    instancePath: instancePath + "/reports/items/" + i0,
                    schemaPath: "#/properties/reports/properties/items/items/required",
                    keyword: "required",
                    params: { missingProperty: "reportId" },
                    message: "must have required property '" + "reportId" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err18];
                  } else {
                    vErrors.push(err18);
                  }
                  errors++;
                }
                if (data8.outcome === undefined) {
                  const err19 = {
                    instancePath: instancePath + "/reports/items/" + i0,
                    schemaPath: "#/properties/reports/properties/items/items/required",
                    keyword: "required",
                    params: { missingProperty: "outcome" },
                    message: "must have required property '" + "outcome" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err19];
                  } else {
                    vErrors.push(err19);
                  }
                  errors++;
                }
                if (data8.text === undefined) {
                  const err20 = {
                    instancePath: instancePath + "/reports/items/" + i0,
                    schemaPath: "#/properties/reports/properties/items/items/required",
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
                if (data8.disposition === undefined) {
                  const err21 = {
                    instancePath: instancePath + "/reports/items/" + i0,
                    schemaPath: "#/properties/reports/properties/items/items/required",
                    keyword: "required",
                    params: { missingProperty: "disposition" },
                    message: "must have required property '" + "disposition" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err21];
                  } else {
                    vErrors.push(err21);
                  }
                  errors++;
                }
                if (data8.receivedAt === undefined) {
                  const err22 = {
                    instancePath: instancePath + "/reports/items/" + i0,
                    schemaPath: "#/properties/reports/properties/items/items/required",
                    keyword: "required",
                    params: { missingProperty: "receivedAt" },
                    message: "must have required property '" + "receivedAt" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err22];
                  } else {
                    vErrors.push(err22);
                  }
                  errors++;
                }
                for (const key2 in data8) {
                  if (
                    !(
                      key2 === "reportId" ||
                      key2 === "outcome" ||
                      key2 === "text" ||
                      key2 === "outputCitationRef" ||
                      key2 === "disposition" ||
                      key2 === "receivedAt"
                    )
                  ) {
                    const err23 = {
                      instancePath: instancePath + "/reports/items/" + i0,
                      schemaPath: "#/properties/reports/properties/items/items/additionalProperties",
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
                if (data8.reportId !== undefined) {
                  let data9 = data8.reportId;
                  if (typeof data9 === "string") {
                    if (!pattern4.test(data9)) {
                      const err24 = {
                        instancePath: instancePath + "/reports/items/" + i0 + "/reportId",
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
                      instancePath: instancePath + "/reports/items/" + i0 + "/reportId",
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
                if (data8.outcome !== undefined) {
                  let data10 = data8.outcome;
                  if (typeof data10 !== "string") {
                    const err26 = {
                      instancePath: instancePath + "/reports/items/" + i0 + "/outcome",
                      schemaPath: "#/properties/reports/properties/items/items/properties/outcome/type",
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
                  if (!(data10 === "done" || data10 === "failed" || data10 === "unsure")) {
                    const err27 = {
                      instancePath: instancePath + "/reports/items/" + i0 + "/outcome",
                      schemaPath: "#/properties/reports/properties/items/items/properties/outcome/enum",
                      keyword: "enum",
                      params: {
                        allowedValues: schema115.properties.reports.properties.items.items.properties.outcome.enum,
                      },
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
                if (data8.text !== undefined) {
                  let data11 = data8.text;
                  if (typeof data11 === "string") {
                    if (func1(data11) > 8192) {
                      const err28 = {
                        instancePath: instancePath + "/reports/items/" + i0 + "/text",
                        schemaPath: "#/properties/reports/properties/items/items/properties/text/maxLength",
                        keyword: "maxLength",
                        params: { limit: 8192 },
                        message: "must NOT have more than 8192 characters",
                      };
                      if (vErrors === null) {
                        vErrors = [err28];
                      } else {
                        vErrors.push(err28);
                      }
                      errors++;
                    }
                    if (func1(data11) < 1) {
                      const err29 = {
                        instancePath: instancePath + "/reports/items/" + i0 + "/text",
                        schemaPath: "#/properties/reports/properties/items/items/properties/text/minLength",
                        keyword: "minLength",
                        params: { limit: 1 },
                        message: "must NOT have fewer than 1 characters",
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
                      instancePath: instancePath + "/reports/items/" + i0 + "/text",
                      schemaPath: "#/properties/reports/properties/items/items/properties/text/type",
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
                if (data8.outputCitationRef !== undefined) {
                  let data12 = data8.outputCitationRef;
                  if (typeof data12 === "string") {
                    if (!pattern4.test(data12)) {
                      const err31 = {
                        instancePath: instancePath + "/reports/items/" + i0 + "/outputCitationRef",
                        schemaPath: "urn:factory:common:Id:1/pattern",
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
                      instancePath: instancePath + "/reports/items/" + i0 + "/outputCitationRef",
                      schemaPath: "urn:factory:common:Id:1/type",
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
                if (data8.disposition !== undefined) {
                  let data13 = data8.disposition;
                  if (typeof data13 !== "string") {
                    const err33 = {
                      instancePath: instancePath + "/reports/items/" + i0 + "/disposition",
                      schemaPath: "#/properties/reports/properties/items/items/properties/disposition/type",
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
                      data13 === "pending" ||
                      data13 === "accepted" ||
                      data13 === "late_report" ||
                      data13 === "report_while_checking"
                    )
                  ) {
                    const err34 = {
                      instancePath: instancePath + "/reports/items/" + i0 + "/disposition",
                      schemaPath: "#/properties/reports/properties/items/items/properties/disposition/enum",
                      keyword: "enum",
                      params: {
                        allowedValues: schema115.properties.reports.properties.items.items.properties.disposition.enum,
                      },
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
                if (data8.receivedAt !== undefined) {
                  let data14 = data8.receivedAt;
                  if (typeof data14 === "string") {
                    if (!pattern8.test(data14)) {
                      const err35 = {
                        instancePath: instancePath + "/reports/items/" + i0 + "/receivedAt",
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
                    if (!formats0(data14)) {
                      const err36 = {
                        instancePath: instancePath + "/reports/items/" + i0 + "/receivedAt",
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
                      instancePath: instancePath + "/reports/items/" + i0 + "/receivedAt",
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
                  instancePath: instancePath + "/reports/items/" + i0,
                  schemaPath: "#/properties/reports/properties/items/items/type",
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
              instancePath: instancePath + "/reports/items",
              schemaPath: "#/properties/reports/properties/items/type",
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
        if (data6.nextCursor !== undefined) {
          let data15 = data6.nextCursor;
          if (typeof data15 === "string") {
            if (!pattern51.test(data15)) {
              const err40 = {
                instancePath: instancePath + "/reports/nextCursor",
                schemaPath: "#/properties/reports/properties/nextCursor/pattern",
                keyword: "pattern",
                params: { pattern: "^[A-Za-z0-9_-]{1,512}$" },
                message: 'must match pattern "' + "^[A-Za-z0-9_-]{1,512}$" + '"',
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
              instancePath: instancePath + "/reports/nextCursor",
              schemaPath: "#/properties/reports/properties/nextCursor/type",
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
          instancePath: instancePath + "/reports",
          schemaPath: "#/properties/reports/type",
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
    if (data.lastObservation !== undefined) {
      if (
        !validate24(data.lastObservation, {
          instancePath: instancePath + "/lastObservation",
          parentData: data,
          parentDataProperty: "lastObservation",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate24.errors : vErrors.concat(validate24.errors);
        errors = vErrors.length;
      }
    }
    if (data.nextCheckAt !== undefined) {
      let data17 = data.nextCheckAt;
      if (typeof data17 === "string") {
        if (!pattern8.test(data17)) {
          const err43 = {
            instancePath: instancePath + "/nextCheckAt",
            schemaPath: "urn:factory:common:Instant:1/pattern",
            keyword: "pattern",
            params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" },
            message: 'must match pattern "' + "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err43];
          } else {
            vErrors.push(err43);
          }
          errors++;
        }
        if (!formats0(data17)) {
          const err44 = {
            instancePath: instancePath + "/nextCheckAt",
            schemaPath: "urn:factory:common:Instant:1/format",
            keyword: "format",
            params: { format: "date-time" },
            message: 'must match format "' + "date-time" + '"',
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
          instancePath: instancePath + "/nextCheckAt",
          schemaPath: "urn:factory:common:Instant:1/type",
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
    if (data.waiters !== undefined) {
      let data18 = data.waiters;
      if (data18 && typeof data18 == "object" && !Array.isArray(data18)) {
        if (data18.items === undefined) {
          const err46 = {
            instancePath: instancePath + "/waiters",
            schemaPath: "#/properties/waiters/required",
            keyword: "required",
            params: { missingProperty: "items" },
            message: "must have required property '" + "items" + "'",
          };
          if (vErrors === null) {
            vErrors = [err46];
          } else {
            vErrors.push(err46);
          }
          errors++;
        }
        for (const key3 in data18) {
          if (!(key3 === "items" || key3 === "nextCursor")) {
            const err47 = {
              instancePath: instancePath + "/waiters",
              schemaPath: "#/properties/waiters/additionalProperties",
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
        if (data18.items !== undefined) {
          let data19 = data18.items;
          if (Array.isArray(data19)) {
            if (data19.length > 200) {
              const err48 = {
                instancePath: instancePath + "/waiters/items",
                schemaPath: "#/properties/waiters/properties/items/maxItems",
                keyword: "maxItems",
                params: { limit: 200 },
                message: "must NOT have more than 200 items",
              };
              if (vErrors === null) {
                vErrors = [err48];
              } else {
                vErrors.push(err48);
              }
              errors++;
            }
            const len1 = data19.length;
            for (let i1 = 0; i1 < len1; i1++) {
              let data20 = data19[i1];
              if (data20 && typeof data20 == "object" && !Array.isArray(data20)) {
                if (data20.assignmentId === undefined) {
                  const err49 = {
                    instancePath: instancePath + "/waiters/items/" + i1,
                    schemaPath: "#/properties/waiters/properties/items/items/required",
                    keyword: "required",
                    params: { missingProperty: "assignmentId" },
                    message: "must have required property '" + "assignmentId" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err49];
                  } else {
                    vErrors.push(err49);
                  }
                  errors++;
                }
                if (data20.itemId === undefined) {
                  const err50 = {
                    instancePath: instancePath + "/waiters/items/" + i1,
                    schemaPath: "#/properties/waiters/properties/items/items/required",
                    keyword: "required",
                    params: { missingProperty: "itemId" },
                    message: "must have required property '" + "itemId" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err50];
                  } else {
                    vErrors.push(err50);
                  }
                  errors++;
                }
                for (const key4 in data20) {
                  if (!(key4 === "assignmentId" || key4 === "itemId" || key4 === "endedAs")) {
                    const err51 = {
                      instancePath: instancePath + "/waiters/items/" + i1,
                      schemaPath: "#/properties/waiters/properties/items/items/additionalProperties",
                      keyword: "additionalProperties",
                      params: { additionalProperty: key4 },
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
                if (data20.assignmentId !== undefined) {
                  let data21 = data20.assignmentId;
                  if (typeof data21 === "string") {
                    if (!pattern4.test(data21)) {
                      const err52 = {
                        instancePath: instancePath + "/waiters/items/" + i1 + "/assignmentId",
                        schemaPath: "urn:factory:common:AssignmentId:1/pattern",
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
                      instancePath: instancePath + "/waiters/items/" + i1 + "/assignmentId",
                      schemaPath: "urn:factory:common:AssignmentId:1/type",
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
                if (data20.itemId !== undefined) {
                  let data22 = data20.itemId;
                  if (typeof data22 === "string") {
                    if (!pattern4.test(data22)) {
                      const err54 = {
                        instancePath: instancePath + "/waiters/items/" + i1 + "/itemId",
                        schemaPath: "urn:factory:common:ItemId:1/pattern",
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
                      instancePath: instancePath + "/waiters/items/" + i1 + "/itemId",
                      schemaPath: "urn:factory:common:ItemId:1/type",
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
                if (data20.endedAs !== undefined) {
                  let data23 = data20.endedAs;
                  if (typeof data23 !== "string") {
                    const err56 = {
                      instancePath: instancePath + "/waiters/items/" + i1 + "/endedAs",
                      schemaPath: "#/properties/waiters/properties/items/items/properties/endedAs/type",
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
                  if (!(data23 === "done" || data23 === "cancelled")) {
                    const err57 = {
                      instancePath: instancePath + "/waiters/items/" + i1 + "/endedAs",
                      schemaPath: "#/properties/waiters/properties/items/items/properties/endedAs/enum",
                      keyword: "enum",
                      params: {
                        allowedValues: schema115.properties.waiters.properties.items.items.properties.endedAs.enum,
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
              } else {
                const err58 = {
                  instancePath: instancePath + "/waiters/items/" + i1,
                  schemaPath: "#/properties/waiters/properties/items/items/type",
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
              instancePath: instancePath + "/waiters/items",
              schemaPath: "#/properties/waiters/properties/items/type",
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
        if (data18.nextCursor !== undefined) {
          let data24 = data18.nextCursor;
          if (typeof data24 === "string") {
            if (!pattern51.test(data24)) {
              const err60 = {
                instancePath: instancePath + "/waiters/nextCursor",
                schemaPath: "#/properties/waiters/properties/nextCursor/pattern",
                keyword: "pattern",
                params: { pattern: "^[A-Za-z0-9_-]{1,512}$" },
                message: 'must match pattern "' + "^[A-Za-z0-9_-]{1,512}$" + '"',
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
              instancePath: instancePath + "/waiters/nextCursor",
              schemaPath: "#/properties/waiters/properties/nextCursor/type",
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
          instancePath: instancePath + "/waiters",
          schemaPath: "#/properties/waiters/type",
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
    }
    if (data.createdAt !== undefined) {
      let data25 = data.createdAt;
      if (typeof data25 === "string") {
        if (!pattern8.test(data25)) {
          const err63 = {
            instancePath: instancePath + "/createdAt",
            schemaPath: "urn:factory:common:Instant:1/pattern",
            keyword: "pattern",
            params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" },
            message: 'must match pattern "' + "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err63];
          } else {
            vErrors.push(err63);
          }
          errors++;
        }
        if (!formats0(data25)) {
          const err64 = {
            instancePath: instancePath + "/createdAt",
            schemaPath: "urn:factory:common:Instant:1/format",
            keyword: "format",
            params: { format: "date-time" },
            message: 'must match format "' + "date-time" + '"',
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
          instancePath: instancePath + "/createdAt",
          schemaPath: "urn:factory:common:Instant:1/type",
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
    if (data.closedReason !== undefined) {
      let data26 = data.closedReason;
      if (typeof data26 !== "string") {
        const err66 = {
          instancePath: instancePath + "/closedReason",
          schemaPath: "#/properties/closedReason/type",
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
      if (!(data26 === "item_cancelled" || data26 === "owner_cancelled")) {
        const err67 = {
          instancePath: instancePath + "/closedReason",
          schemaPath: "#/properties/closedReason/enum",
          keyword: "enum",
          params: { allowedValues: schema115.properties.closedReason.enum },
          message: "must be equal to one of the allowed values",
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
      schemaPath: "#/type",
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
  validate52.errors = vErrors;
  return errors === 0;
}
validate52.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateHumanStepWithdrawnSignal = validate59;
const schema132 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:human-desk:HumanStepWithdrawnSignal:1",
  title: "HumanStepWithdrawnSignal",
  $comment: "lifecycle: draft. The owning feature sets the final fields before it moves to published.",
  description:
    "Input to humanDesk.stepWithdrawn.v1 and humanDesk.withdrawWaiter.v1. Within the project, (stepId, assignmentId) identifies one wait. Under the step row lock shared with joins and close, verify that the assignment waits on this step and that the assignment or its item was cancelled before ending the wait. A retry returns the first result even if the remaining waiters have since changed.",
  type: "object",
  additionalProperties: false,
  required: ["projectId", "stepId", "assignmentId"],
  properties: {
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    stepId: { $ref: "urn:factory:common:Id:1" },
    assignmentId: { $ref: "urn:factory:common:AssignmentId:1" },
  },
};
function validate59(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:human-desk:HumanStepWithdrawnSignal:1" */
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
    if (data.stepId === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "stepId" },
        message: "must have required property '" + "stepId" + "'",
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
    for (const key0 in data) {
      if (!(key0 === "projectId" || key0 === "stepId" || key0 === "assignmentId")) {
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
    if (data.stepId !== undefined) {
      let data1 = data.stepId;
      if (typeof data1 === "string") {
        if (!pattern4.test(data1)) {
          const err6 = {
            instancePath: instancePath + "/stepId",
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
          instancePath: instancePath + "/stepId",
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
      let data2 = data.assignmentId;
      if (typeof data2 === "string") {
        if (!pattern4.test(data2)) {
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
  validate59.errors = vErrors;
  return errors === 0;
}
validate59.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateInstructions = validate56;
export const validateObservationDiagnosis = validate60;
function validate60(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:human-desk:ObservationDiagnosis:1" */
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
    if (data.code === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "code" },
        message: "must have required property '" + "code" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "code" || key0 === "target")) {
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
    if (data.code !== undefined) {
      let data0 = data.code;
      if (typeof data0 !== "string") {
        const err2 = {
          instancePath: instancePath + "/code",
          schemaPath: "#/properties/code/type",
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
      if (
        !(
          data0 === "missing_binding" ||
          data0 === "binding_unverified" ||
          data0 === "binding_failing" ||
          data0 === "credential_not_updated" ||
          data0 === "previous_value_still_valid" ||
          data0 === "invalid_private_key" ||
          data0 === "app_credentials_invalid" ||
          data0 === "installation_not_found" ||
          data0 === "installation_suspended" ||
          data0 === "missing_permission" ||
          data0 === "excessive_permission" ||
          data0 === "repository_not_accessible" ||
          data0 === "poc_protection_not_enforced" ||
          data0 === "oauth_token_rejected" ||
          data0 === "organization_mismatch" ||
          data0 === "team_not_accessible" ||
          data0 === "health_check_failed"
        )
      ) {
        const err3 = {
          instancePath: instancePath + "/code",
          schemaPath: "#/properties/code/enum",
          keyword: "enum",
          params: { allowedValues: schema49.properties.code.enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err3];
        } else {
          vErrors.push(err3);
        }
        errors++;
      }
    }
    if (data.target !== undefined) {
      let data1 = data.target;
      if (typeof data1 === "string") {
        if (!pattern20.test(data1)) {
          const err4 = {
            instancePath: instancePath + "/target",
            schemaPath: "#/properties/target/pattern",
            keyword: "pattern",
            params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$" },
            message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$" + '"',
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
          instancePath: instancePath + "/target",
          schemaPath: "#/properties/target/type",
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
  validate60.errors = vErrors;
  return errors === 0;
}
validate60.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateOpenStepRequest = validate61;
const schema137 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:human-desk:OpenStepRequest:1",
  title: "OpenStepRequest",
  $comment: "lifecycle: draft. The owning feature sets the final fields before it moves to published.",
  description: "Input to humanDesk.openStep.v1: build and store the step's instructions and resolve its schedules.",
  type: "object",
  additionalProperties: false,
  required: ["stepId", "scope"],
  properties: { stepId: { $ref: "urn:factory:common:Id:1" }, scope: { $ref: "urn:factory:common:Scope:1" } },
};
function validate61(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:human-desk:OpenStepRequest:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate61.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (data && typeof data == "object" && !Array.isArray(data)) {
    if (data.stepId === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "stepId" },
        message: "must have required property '" + "stepId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.scope === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "scope" },
        message: "must have required property '" + "scope" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "stepId" || key0 === "scope")) {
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
    if (data.stepId !== undefined) {
      let data0 = data.stepId;
      if (typeof data0 === "string") {
        if (!pattern4.test(data0)) {
          const err3 = {
            instancePath: instancePath + "/stepId",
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
          instancePath: instancePath + "/stepId",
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
    if (data.scope !== undefined) {
      if (
        !validate40(data.scope, {
          instancePath: instancePath + "/scope",
          parentData: data,
          parentDataProperty: "scope",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate40.errors : vErrors.concat(validate40.errors);
        errors = vErrors.length;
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
  validate61.errors = vErrors;
  return errors === 0;
}
validate61.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateOpenStepResult = validate63;
const schema139 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:human-desk:OpenStepResult:1",
  title: "OpenStepResult",
  $comment: "lifecycle: draft. The owning feature sets the final fields before it moves to published.",
  description:
    "Result of humanDesk.openStep.v1: the stored instructions reference and the reminder, re-check and reconciliation schedules resolved when the step opened.",
  type: "object",
  additionalProperties: false,
  required: ["stepId", "instructionsRef", "remindAfterMs", "recheckAfterMs", "reconcileIntervalMs"],
  properties: {
    stepId: { $ref: "urn:factory:common:Id:1" },
    instructionsRef: { $ref: "urn:factory:common:Id:1" },
    remindAfterMs: { type: "array", minItems: 1, items: { type: "integer", minimum: 1, maximum: 9007199254740991 } },
    recheckAfterMs: { type: "array", minItems: 1, items: { type: "integer", minimum: 1, maximum: 9007199254740991 } },
    reconcileIntervalMs: { type: "integer", minimum: 1, maximum: 9007199254740991 },
  },
};
function validate63(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:human-desk:OpenStepResult:1" */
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
    if (data.stepId === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "stepId" },
        message: "must have required property '" + "stepId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.instructionsRef === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "instructionsRef" },
        message: "must have required property '" + "instructionsRef" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.remindAfterMs === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "remindAfterMs" },
        message: "must have required property '" + "remindAfterMs" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.recheckAfterMs === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "recheckAfterMs" },
        message: "must have required property '" + "recheckAfterMs" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.reconcileIntervalMs === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "reconcileIntervalMs" },
        message: "must have required property '" + "reconcileIntervalMs" + "'",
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
          key0 === "stepId" ||
          key0 === "instructionsRef" ||
          key0 === "remindAfterMs" ||
          key0 === "recheckAfterMs" ||
          key0 === "reconcileIntervalMs"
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
    if (data.stepId !== undefined) {
      let data0 = data.stepId;
      if (typeof data0 === "string") {
        if (!pattern4.test(data0)) {
          const err6 = {
            instancePath: instancePath + "/stepId",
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
          instancePath: instancePath + "/stepId",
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
    if (data.instructionsRef !== undefined) {
      let data1 = data.instructionsRef;
      if (typeof data1 === "string") {
        if (!pattern4.test(data1)) {
          const err8 = {
            instancePath: instancePath + "/instructionsRef",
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
          instancePath: instancePath + "/instructionsRef",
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
    if (data.remindAfterMs !== undefined) {
      let data2 = data.remindAfterMs;
      if (Array.isArray(data2)) {
        if (data2.length < 1) {
          const err10 = {
            instancePath: instancePath + "/remindAfterMs",
            schemaPath: "#/properties/remindAfterMs/minItems",
            keyword: "minItems",
            params: { limit: 1 },
            message: "must NOT have fewer than 1 items",
          };
          if (vErrors === null) {
            vErrors = [err10];
          } else {
            vErrors.push(err10);
          }
          errors++;
        }
        const len0 = data2.length;
        for (let i0 = 0; i0 < len0; i0++) {
          let data3 = data2[i0];
          if (!(typeof data3 == "number" && !(data3 % 1) && !isNaN(data3) && isFinite(data3))) {
            const err11 = {
              instancePath: instancePath + "/remindAfterMs/" + i0,
              schemaPath: "#/properties/remindAfterMs/items/type",
              keyword: "type",
              params: { type: "integer" },
              message: "must be integer",
            };
            if (vErrors === null) {
              vErrors = [err11];
            } else {
              vErrors.push(err11);
            }
            errors++;
          }
          if (typeof data3 == "number" && isFinite(data3)) {
            if (data3 > 9007199254740991 || isNaN(data3)) {
              const err12 = {
                instancePath: instancePath + "/remindAfterMs/" + i0,
                schemaPath: "#/properties/remindAfterMs/items/maximum",
                keyword: "maximum",
                params: { comparison: "<=", limit: 9007199254740991 },
                message: "must be <= 9007199254740991",
              };
              if (vErrors === null) {
                vErrors = [err12];
              } else {
                vErrors.push(err12);
              }
              errors++;
            }
            if (data3 < 1 || isNaN(data3)) {
              const err13 = {
                instancePath: instancePath + "/remindAfterMs/" + i0,
                schemaPath: "#/properties/remindAfterMs/items/minimum",
                keyword: "minimum",
                params: { comparison: ">=", limit: 1 },
                message: "must be >= 1",
              };
              if (vErrors === null) {
                vErrors = [err13];
              } else {
                vErrors.push(err13);
              }
              errors++;
            }
          }
        }
      } else {
        const err14 = {
          instancePath: instancePath + "/remindAfterMs",
          schemaPath: "#/properties/remindAfterMs/type",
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
    if (data.recheckAfterMs !== undefined) {
      let data4 = data.recheckAfterMs;
      if (Array.isArray(data4)) {
        if (data4.length < 1) {
          const err15 = {
            instancePath: instancePath + "/recheckAfterMs",
            schemaPath: "#/properties/recheckAfterMs/minItems",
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
        const len1 = data4.length;
        for (let i1 = 0; i1 < len1; i1++) {
          let data5 = data4[i1];
          if (!(typeof data5 == "number" && !(data5 % 1) && !isNaN(data5) && isFinite(data5))) {
            const err16 = {
              instancePath: instancePath + "/recheckAfterMs/" + i1,
              schemaPath: "#/properties/recheckAfterMs/items/type",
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
          if (typeof data5 == "number" && isFinite(data5)) {
            if (data5 > 9007199254740991 || isNaN(data5)) {
              const err17 = {
                instancePath: instancePath + "/recheckAfterMs/" + i1,
                schemaPath: "#/properties/recheckAfterMs/items/maximum",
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
            if (data5 < 1 || isNaN(data5)) {
              const err18 = {
                instancePath: instancePath + "/recheckAfterMs/" + i1,
                schemaPath: "#/properties/recheckAfterMs/items/minimum",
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
      } else {
        const err19 = {
          instancePath: instancePath + "/recheckAfterMs",
          schemaPath: "#/properties/recheckAfterMs/type",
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
    if (data.reconcileIntervalMs !== undefined) {
      let data6 = data.reconcileIntervalMs;
      if (!(typeof data6 == "number" && !(data6 % 1) && !isNaN(data6) && isFinite(data6))) {
        const err20 = {
          instancePath: instancePath + "/reconcileIntervalMs",
          schemaPath: "#/properties/reconcileIntervalMs/type",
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
      if (typeof data6 == "number" && isFinite(data6)) {
        if (data6 > 9007199254740991 || isNaN(data6)) {
          const err21 = {
            instancePath: instancePath + "/reconcileIntervalMs",
            schemaPath: "#/properties/reconcileIntervalMs/maximum",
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
        if (data6 < 1 || isNaN(data6)) {
          const err22 = {
            instancePath: instancePath + "/reconcileIntervalMs",
            schemaPath: "#/properties/reconcileIntervalMs/minimum",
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
  validate63.errors = vErrors;
  return errors === 0;
}
validate63.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validatePolicyApprovalRequest = validate64;
const schema142 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:human-desk:PolicyApprovalRequest:1",
  title: "PolicyApprovalRequest",
  $comment:
    "lifecycle: draft. The design names this shape without fields; the owning feature sets the final fields before it moves to published.",
  description:
    "The input of approval.request.v1, after a policy decision: open an approval with a scope fixed when it opens, or attach a step to an existing approval. The authority context is never supplied by the caller.",
  type: "object",
  discriminator: { propertyName: "variant" },
  oneOf: [
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "scope", "authorizationRef", "proposalRef", "approvalScope"],
      properties: {
        variant: { const: "open" },
        scope: { $ref: "urn:factory:common:Scope:1" },
        authorizationRef: { $ref: "urn:factory:common:Id:1" },
        proposalRef: { $ref: "urn:factory:common:Id:1" },
        approvalScope: { $ref: "urn:factory:security:ApprovalScope:1" },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "scope", "authorizationRef", "approvalId", "operationKey", "stepId"],
      properties: {
        variant: { const: "attach" },
        scope: { $ref: "urn:factory:common:Scope:1" },
        authorizationRef: { $ref: "urn:factory:common:Id:1" },
        approvalId: { $ref: "urn:factory:common:Id:1" },
        operationKey: { $ref: "urn:factory:common:Id:1" },
        stepId: { $ref: "urn:factory:common:Id:1" },
      },
    },
  ],
};
const schema145 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:security:ApprovalScope:1",
  title: "ApprovalScope",
  description:
    "One approval decision over an immutable, ordered, non-empty list of step scopes. scopeDigest covers the whole approval and is never an invocation key: every step of a gate shares it. evidenceDigest is the digest of the whole ApprovalEvidenceBundle shown to the approver. An action approval covers one step and expires; a gate has no actionKind, no expiry and riskTier T3; no two steps share an identity (rules approval-kind and steps-distinct in src/rules.ts).",
  type: "object",
  additionalProperties: false,
  required: [
    "approvalId",
    "kind",
    "actorRef",
    "approverEligibilityRef",
    "policyRevision",
    "riskTier",
    "evidenceRefs",
    "evidenceDigest",
    "steps",
    "scopeDigest",
  ],
  properties: {
    approvalId: { $ref: "urn:factory:common:Id:1" },
    kind: { type: "string", enum: ["action", "gate"] },
    actionKind: { type: "string", enum: ["ordinary", "release"] },
    actorRef: { $ref: "urn:factory:common:ActorRef:1" },
    approverEligibilityRef: { $ref: "urn:factory:common:Id:1" },
    policyRevision: { $ref: "urn:factory:common:Id:1" },
    expiresAt: { $ref: "urn:factory:common:Instant:1" },
    riskTier: { type: "string", enum: ["T0", "T1", "T2", "T3"] },
    evidenceRefs: {
      type: "array",
      items: { $ref: "urn:factory:common:Id:1" },
      uniqueItems: true,
      "x-factory-set": true,
    },
    evidenceDigest: { $ref: "urn:factory:common:Digest:1", "x-factory-digest": "canonical" },
    steps: { type: "array", minItems: 1, items: { $ref: "urn:factory:security:ApprovalStepScope:1" } },
    scopeDigest: { $ref: "urn:factory:common:Digest:1", "x-factory-digest": "canonical" },
  },
};
const func0 = req2.default;
const schema152 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:security:ApprovalStepScope:1",
  title: "ApprovalStepScope",
  description:
    "One step of an approval: what that step, and no other, is authorized to do. stepScopeDigest is the digest of this entry without stepScopeDigest (absent optional fields omitted, never null), computed only by stepScopeDigest in the ./digest entry; it keys the step's invocation record with the approval ID.",
  type: "object",
  additionalProperties: false,
  required: [
    "operationKey",
    "stepId",
    "action",
    "targetRef",
    "audience",
    "finalRepresentationDigest",
    "evidenceDigest",
    "conditions",
    "maximumInvocations",
    "stepScopeDigest",
  ],
  properties: {
    operationKey: { $ref: "urn:factory:common:Id:1" },
    stepId: { $ref: "urn:factory:common:Id:1" },
    action: { $ref: "urn:factory:common:Id:1" },
    targetRef: { $ref: "urn:factory:security:StepTarget:1" },
    audience: { $ref: "urn:factory:common:Digest:1" },
    finalRepresentationDigest: { $ref: "urn:factory:common:Digest:1" },
    artifactRevision: { type: "string", minLength: 1 },
    evidenceDigest: { $ref: "urn:factory:common:Digest:1", "x-factory-digest": "canonical" },
    conditions: {
      description: "Ordered; not a set, so reordering changes the digest.",
      type: "array",
      items: { $ref: "urn:factory:security:DeterministicCondition:1" },
    },
    maximumInvocations: {
      description:
        "Exactly one in this major; the invocation record keyed by (approvalId, stepScopeDigest) holds one use.",
      const: 1,
    },
    stepScopeDigest: { $ref: "urn:factory:common:Digest:1", "x-factory-digest": "canonical" },
  },
};
const schema156 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:security:StepTarget:1",
  title: "StepTarget",
  description: "What one approved step acts on, in the target system's own terms.",
  type: "object",
  additionalProperties: false,
  required: ["system", "object"],
  properties: {
    system: { $ref: "urn:factory:common:Id:1" },
    object: { type: "string", minLength: 1 },
    revision: { type: "string", minLength: 1 },
  },
};
function validate69(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:security:StepTarget:1" */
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
    if (data.system === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "system" },
        message: "must have required property '" + "system" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.object === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "object" },
        message: "must have required property '" + "object" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "system" || key0 === "object" || key0 === "revision")) {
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
    if (data.system !== undefined) {
      let data0 = data.system;
      if (typeof data0 === "string") {
        if (!pattern4.test(data0)) {
          const err3 = {
            instancePath: instancePath + "/system",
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
          instancePath: instancePath + "/system",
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
    if (data.object !== undefined) {
      let data1 = data.object;
      if (typeof data1 === "string") {
        if (func1(data1) < 1) {
          const err5 = {
            instancePath: instancePath + "/object",
            schemaPath: "#/properties/object/minLength",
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
      } else {
        const err6 = {
          instancePath: instancePath + "/object",
          schemaPath: "#/properties/object/type",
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
        if (func1(data2) < 1) {
          const err7 = {
            instancePath: instancePath + "/revision",
            schemaPath: "#/properties/revision/minLength",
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
          instancePath: instancePath + "/revision",
          schemaPath: "#/properties/revision/type",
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
  validate69.errors = vErrors;
  return errors === 0;
}
validate69.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
const schema161 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:security:DeterministicCondition:1",
  title: "DeterministicCondition",
  description:
    'A condition trusted code evaluates from closed values in a step\'s final check, such as "hosted CI green on this head". An unmet condition denies the step without voiding the approval.',
  type: "object",
  additionalProperties: false,
  required: ["variant"],
  properties: {
    variant: { $ref: "urn:factory:common:Id:1" },
    parameters: {
      type: "object",
      description:
        "Named string parameters; any name the condition defines, except an authority field, which trusted code derives and a condition cannot set.",
      "x-factory-map": {
        key: "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)[\\s\\S]*$",
      },
      additionalProperties: false,
      patternProperties: {
        "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)[\\s\\S]*$": {
          type: "string",
        },
      },
    },
  },
};
const pattern127 = new RegExp(
  "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)[\\s\\S]*$",
  "u",
);
function validate71(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:security:DeterministicCondition:1" */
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
    for (const key0 in data) {
      if (!(key0 === "variant" || key0 === "parameters")) {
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
    if (data.variant !== undefined) {
      let data0 = data.variant;
      if (typeof data0 === "string") {
        if (!pattern4.test(data0)) {
          const err2 = {
            instancePath: instancePath + "/variant",
            schemaPath: "urn:factory:common:Id:1/pattern",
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
          instancePath: instancePath + "/variant",
          schemaPath: "urn:factory:common:Id:1/type",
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
    if (data.parameters !== undefined) {
      let data1 = data.parameters;
      if (data1 && typeof data1 == "object" && !Array.isArray(data1)) {
        for (const key1 in data1) {
          if (!pattern127.test(key1)) {
            const err4 = {
              instancePath: instancePath + "/parameters",
              schemaPath: "#/properties/parameters/additionalProperties",
              keyword: "additionalProperties",
              params: { additionalProperty: key1 },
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
        for (const key2 in data1) {
          if (pattern127.test(key2)) {
            if (typeof data1[key2] !== "string") {
              const err5 = {
                instancePath: instancePath + "/parameters/" + key2.replace(/~/g, "~0").replace(/\//g, "~1"),
                schemaPath:
                  "#/properties/parameters/patternProperties/%5E(%3F!(%3F%3Aactor%7CactorRef%7CprojectId%7Cgeneration%7Cfence%7Clabels%7CapprovalRef%7CapprovalId%7Capprovals)%24)%5B%5Cs%5CS%5D*%24/type",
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
        }
      } else {
        const err6 = {
          instancePath: instancePath + "/parameters",
          schemaPath: "#/properties/parameters/type",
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
  validate71.errors = vErrors;
  return errors === 0;
}
validate71.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
function validate68(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:security:ApprovalStepScope:1" */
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
    if (data.operationKey === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "operationKey" },
        message: "must have required property '" + "operationKey" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.stepId === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "stepId" },
        message: "must have required property '" + "stepId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.action === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "action" },
        message: "must have required property '" + "action" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.targetRef === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "targetRef" },
        message: "must have required property '" + "targetRef" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.audience === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "audience" },
        message: "must have required property '" + "audience" + "'",
      };
      if (vErrors === null) {
        vErrors = [err4];
      } else {
        vErrors.push(err4);
      }
      errors++;
    }
    if (data.finalRepresentationDigest === undefined) {
      const err5 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "finalRepresentationDigest" },
        message: "must have required property '" + "finalRepresentationDigest" + "'",
      };
      if (vErrors === null) {
        vErrors = [err5];
      } else {
        vErrors.push(err5);
      }
      errors++;
    }
    if (data.evidenceDigest === undefined) {
      const err6 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "evidenceDigest" },
        message: "must have required property '" + "evidenceDigest" + "'",
      };
      if (vErrors === null) {
        vErrors = [err6];
      } else {
        vErrors.push(err6);
      }
      errors++;
    }
    if (data.conditions === undefined) {
      const err7 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "conditions" },
        message: "must have required property '" + "conditions" + "'",
      };
      if (vErrors === null) {
        vErrors = [err7];
      } else {
        vErrors.push(err7);
      }
      errors++;
    }
    if (data.maximumInvocations === undefined) {
      const err8 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "maximumInvocations" },
        message: "must have required property '" + "maximumInvocations" + "'",
      };
      if (vErrors === null) {
        vErrors = [err8];
      } else {
        vErrors.push(err8);
      }
      errors++;
    }
    if (data.stepScopeDigest === undefined) {
      const err9 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "stepScopeDigest" },
        message: "must have required property '" + "stepScopeDigest" + "'",
      };
      if (vErrors === null) {
        vErrors = [err9];
      } else {
        vErrors.push(err9);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!func13.call(schema152.properties, key0)) {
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
    if (data.operationKey !== undefined) {
      let data0 = data.operationKey;
      if (typeof data0 === "string") {
        if (!pattern4.test(data0)) {
          const err11 = {
            instancePath: instancePath + "/operationKey",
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
          instancePath: instancePath + "/operationKey",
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
    if (data.stepId !== undefined) {
      let data1 = data.stepId;
      if (typeof data1 === "string") {
        if (!pattern4.test(data1)) {
          const err13 = {
            instancePath: instancePath + "/stepId",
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
          instancePath: instancePath + "/stepId",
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
    if (data.action !== undefined) {
      let data2 = data.action;
      if (typeof data2 === "string") {
        if (!pattern4.test(data2)) {
          const err15 = {
            instancePath: instancePath + "/action",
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
          instancePath: instancePath + "/action",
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
    if (data.targetRef !== undefined) {
      if (
        !validate69(data.targetRef, {
          instancePath: instancePath + "/targetRef",
          parentData: data,
          parentDataProperty: "targetRef",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate69.errors : vErrors.concat(validate69.errors);
        errors = vErrors.length;
      }
    }
    if (data.audience !== undefined) {
      let data4 = data.audience;
      if (typeof data4 === "string") {
        if (!pattern5.test(data4)) {
          const err17 = {
            instancePath: instancePath + "/audience",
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
          instancePath: instancePath + "/audience",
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
    if (data.finalRepresentationDigest !== undefined) {
      let data5 = data.finalRepresentationDigest;
      if (typeof data5 === "string") {
        if (!pattern5.test(data5)) {
          const err19 = {
            instancePath: instancePath + "/finalRepresentationDigest",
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
          instancePath: instancePath + "/finalRepresentationDigest",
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
    if (data.artifactRevision !== undefined) {
      let data6 = data.artifactRevision;
      if (typeof data6 === "string") {
        if (func1(data6) < 1) {
          const err21 = {
            instancePath: instancePath + "/artifactRevision",
            schemaPath: "#/properties/artifactRevision/minLength",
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
          instancePath: instancePath + "/artifactRevision",
          schemaPath: "#/properties/artifactRevision/type",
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
    if (data.evidenceDigest !== undefined) {
      let data7 = data.evidenceDigest;
      if (typeof data7 === "string") {
        if (!pattern5.test(data7)) {
          const err23 = {
            instancePath: instancePath + "/evidenceDigest",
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
          instancePath: instancePath + "/evidenceDigest",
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
    if (data.conditions !== undefined) {
      let data8 = data.conditions;
      if (Array.isArray(data8)) {
        const len0 = data8.length;
        for (let i0 = 0; i0 < len0; i0++) {
          if (
            !validate71(data8[i0], {
              instancePath: instancePath + "/conditions/" + i0,
              parentData: data8,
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
        const err25 = {
          instancePath: instancePath + "/conditions",
          schemaPath: "#/properties/conditions/type",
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
    if (data.maximumInvocations !== undefined) {
      if (1 !== data.maximumInvocations) {
        const err26 = {
          instancePath: instancePath + "/maximumInvocations",
          schemaPath: "#/properties/maximumInvocations/const",
          keyword: "const",
          params: { allowedValue: 1 },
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
    if (data.stepScopeDigest !== undefined) {
      let data11 = data.stepScopeDigest;
      if (typeof data11 === "string") {
        if (!pattern5.test(data11)) {
          const err27 = {
            instancePath: instancePath + "/stepScopeDigest",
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
          instancePath: instancePath + "/stepScopeDigest",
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
  validate68.errors = vErrors;
  return errors === 0;
}
validate68.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
function validate66(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:security:ApprovalScope:1" */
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
    if (data.approvalId === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "approvalId" },
        message: "must have required property '" + "approvalId" + "'",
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
    if (data.actorRef === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "actorRef" },
        message: "must have required property '" + "actorRef" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.approverEligibilityRef === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "approverEligibilityRef" },
        message: "must have required property '" + "approverEligibilityRef" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.policyRevision === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "policyRevision" },
        message: "must have required property '" + "policyRevision" + "'",
      };
      if (vErrors === null) {
        vErrors = [err4];
      } else {
        vErrors.push(err4);
      }
      errors++;
    }
    if (data.riskTier === undefined) {
      const err5 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "riskTier" },
        message: "must have required property '" + "riskTier" + "'",
      };
      if (vErrors === null) {
        vErrors = [err5];
      } else {
        vErrors.push(err5);
      }
      errors++;
    }
    if (data.evidenceRefs === undefined) {
      const err6 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "evidenceRefs" },
        message: "must have required property '" + "evidenceRefs" + "'",
      };
      if (vErrors === null) {
        vErrors = [err6];
      } else {
        vErrors.push(err6);
      }
      errors++;
    }
    if (data.evidenceDigest === undefined) {
      const err7 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "evidenceDigest" },
        message: "must have required property '" + "evidenceDigest" + "'",
      };
      if (vErrors === null) {
        vErrors = [err7];
      } else {
        vErrors.push(err7);
      }
      errors++;
    }
    if (data.steps === undefined) {
      const err8 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "steps" },
        message: "must have required property '" + "steps" + "'",
      };
      if (vErrors === null) {
        vErrors = [err8];
      } else {
        vErrors.push(err8);
      }
      errors++;
    }
    if (data.scopeDigest === undefined) {
      const err9 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "scopeDigest" },
        message: "must have required property '" + "scopeDigest" + "'",
      };
      if (vErrors === null) {
        vErrors = [err9];
      } else {
        vErrors.push(err9);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!func13.call(schema145.properties, key0)) {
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
    if (data.approvalId !== undefined) {
      let data0 = data.approvalId;
      if (typeof data0 === "string") {
        if (!pattern4.test(data0)) {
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
    if (data.kind !== undefined) {
      let data1 = data.kind;
      if (typeof data1 !== "string") {
        const err13 = {
          instancePath: instancePath + "/kind",
          schemaPath: "#/properties/kind/type",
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
      if (!(data1 === "action" || data1 === "gate")) {
        const err14 = {
          instancePath: instancePath + "/kind",
          schemaPath: "#/properties/kind/enum",
          keyword: "enum",
          params: { allowedValues: schema145.properties.kind.enum },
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
    if (data.actionKind !== undefined) {
      let data2 = data.actionKind;
      if (typeof data2 !== "string") {
        const err15 = {
          instancePath: instancePath + "/actionKind",
          schemaPath: "#/properties/actionKind/type",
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
      if (!(data2 === "ordinary" || data2 === "release")) {
        const err16 = {
          instancePath: instancePath + "/actionKind",
          schemaPath: "#/properties/actionKind/enum",
          keyword: "enum",
          params: { allowedValues: schema145.properties.actionKind.enum },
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
    if (data.actorRef !== undefined) {
      if (
        !validate54(data.actorRef, {
          instancePath: instancePath + "/actorRef",
          parentData: data,
          parentDataProperty: "actorRef",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate54.errors : vErrors.concat(validate54.errors);
        errors = vErrors.length;
      }
    }
    if (data.approverEligibilityRef !== undefined) {
      let data4 = data.approverEligibilityRef;
      if (typeof data4 === "string") {
        if (!pattern4.test(data4)) {
          const err17 = {
            instancePath: instancePath + "/approverEligibilityRef",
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
          instancePath: instancePath + "/approverEligibilityRef",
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
    if (data.policyRevision !== undefined) {
      let data5 = data.policyRevision;
      if (typeof data5 === "string") {
        if (!pattern4.test(data5)) {
          const err19 = {
            instancePath: instancePath + "/policyRevision",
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
          instancePath: instancePath + "/policyRevision",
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
    if (data.expiresAt !== undefined) {
      let data6 = data.expiresAt;
      if (typeof data6 === "string") {
        if (!pattern8.test(data6)) {
          const err21 = {
            instancePath: instancePath + "/expiresAt",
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
        if (!formats0(data6)) {
          const err22 = {
            instancePath: instancePath + "/expiresAt",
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
          instancePath: instancePath + "/expiresAt",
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
    if (data.riskTier !== undefined) {
      let data7 = data.riskTier;
      if (typeof data7 !== "string") {
        const err24 = {
          instancePath: instancePath + "/riskTier",
          schemaPath: "#/properties/riskTier/type",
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
      if (!(data7 === "T0" || data7 === "T1" || data7 === "T2" || data7 === "T3")) {
        const err25 = {
          instancePath: instancePath + "/riskTier",
          schemaPath: "#/properties/riskTier/enum",
          keyword: "enum",
          params: { allowedValues: schema145.properties.riskTier.enum },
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
    if (data.evidenceRefs !== undefined) {
      let data8 = data.evidenceRefs;
      if (Array.isArray(data8)) {
        const len0 = data8.length;
        for (let i0 = 0; i0 < len0; i0++) {
          let data9 = data8[i0];
          if (typeof data9 === "string") {
            if (!pattern4.test(data9)) {
              const err26 = {
                instancePath: instancePath + "/evidenceRefs/" + i0,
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
              instancePath: instancePath + "/evidenceRefs/" + i0,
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
        let i1 = data8.length;
        let j0;
        if (i1 > 1) {
          outer0: for (; i1--; ) {
            for (j0 = i1; j0--; ) {
              if (func0(data8[i1], data8[j0])) {
                const err28 = {
                  instancePath: instancePath + "/evidenceRefs",
                  schemaPath: "#/properties/evidenceRefs/uniqueItems",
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
          instancePath: instancePath + "/evidenceRefs",
          schemaPath: "#/properties/evidenceRefs/type",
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
    if (data.evidenceDigest !== undefined) {
      let data10 = data.evidenceDigest;
      if (typeof data10 === "string") {
        if (!pattern5.test(data10)) {
          const err30 = {
            instancePath: instancePath + "/evidenceDigest",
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
          instancePath: instancePath + "/evidenceDigest",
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
    if (data.steps !== undefined) {
      let data11 = data.steps;
      if (Array.isArray(data11)) {
        if (data11.length < 1) {
          const err32 = {
            instancePath: instancePath + "/steps",
            schemaPath: "#/properties/steps/minItems",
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
        const len1 = data11.length;
        for (let i2 = 0; i2 < len1; i2++) {
          if (
            !validate68(data11[i2], {
              instancePath: instancePath + "/steps/" + i2,
              parentData: data11,
              parentDataProperty: i2,
              rootData,
              dynamicAnchors,
            })
          ) {
            vErrors = vErrors === null ? validate68.errors : vErrors.concat(validate68.errors);
            errors = vErrors.length;
          }
        }
      } else {
        const err33 = {
          instancePath: instancePath + "/steps",
          schemaPath: "#/properties/steps/type",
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
    if (data.scopeDigest !== undefined) {
      let data13 = data.scopeDigest;
      if (typeof data13 === "string") {
        if (!pattern5.test(data13)) {
          const err34 = {
            instancePath: instancePath + "/scopeDigest",
            schemaPath: "urn:factory:common:Digest:1/pattern",
            keyword: "pattern",
            params: { pattern: "^sha256:[0-9a-f]{64}$" },
            message: 'must match pattern "' + "^sha256:[0-9a-f]{64}$" + '"',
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
          instancePath: instancePath + "/scopeDigest",
          schemaPath: "urn:factory:common:Digest:1/type",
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
  validate66.errors = vErrors;
  return errors === 0;
}
validate66.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
function validate64(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:human-desk:PolicyApprovalRequest:1" */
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
    const tag0 = data.variant;
    if (typeof tag0 == "string") {
      if (tag0 === "open") {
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
          if (data.scope === undefined) {
            const err1 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "scope" },
              message: "must have required property '" + "scope" + "'",
            };
            if (vErrors === null) {
              vErrors = [err1];
            } else {
              vErrors.push(err1);
            }
            errors++;
          }
          if (data.authorizationRef === undefined) {
            const err2 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "authorizationRef" },
              message: "must have required property '" + "authorizationRef" + "'",
            };
            if (vErrors === null) {
              vErrors = [err2];
            } else {
              vErrors.push(err2);
            }
            errors++;
          }
          if (data.proposalRef === undefined) {
            const err3 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "proposalRef" },
              message: "must have required property '" + "proposalRef" + "'",
            };
            if (vErrors === null) {
              vErrors = [err3];
            } else {
              vErrors.push(err3);
            }
            errors++;
          }
          if (data.approvalScope === undefined) {
            const err4 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "approvalScope" },
              message: "must have required property '" + "approvalScope" + "'",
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
                key0 === "scope" ||
                key0 === "authorizationRef" ||
                key0 === "proposalRef" ||
                key0 === "approvalScope"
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
            if ("open" !== data.variant) {
              const err6 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/0/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "open" },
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
          if (data.scope !== undefined) {
            if (
              !validate40(data.scope, {
                instancePath: instancePath + "/scope",
                parentData: data,
                parentDataProperty: "scope",
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate40.errors : vErrors.concat(validate40.errors);
              errors = vErrors.length;
            }
          }
          if (data.authorizationRef !== undefined) {
            let data2 = data.authorizationRef;
            if (typeof data2 === "string") {
              if (!pattern4.test(data2)) {
                const err7 = {
                  instancePath: instancePath + "/authorizationRef",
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
                instancePath: instancePath + "/authorizationRef",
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
          if (data.proposalRef !== undefined) {
            let data3 = data.proposalRef;
            if (typeof data3 === "string") {
              if (!pattern4.test(data3)) {
                const err9 = {
                  instancePath: instancePath + "/proposalRef",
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
                instancePath: instancePath + "/proposalRef",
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
          if (data.approvalScope !== undefined) {
            if (
              !validate66(data.approvalScope, {
                instancePath: instancePath + "/approvalScope",
                parentData: data,
                parentDataProperty: "approvalScope",
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate66.errors : vErrors.concat(validate66.errors);
              errors = vErrors.length;
            }
          }
        } else {
          const err11 = {
            instancePath,
            schemaPath: "#/oneOf/0/type",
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
      } else if (tag0 === "attach") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.variant === undefined) {
            const err12 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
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
          if (data.scope === undefined) {
            const err13 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "scope" },
              message: "must have required property '" + "scope" + "'",
            };
            if (vErrors === null) {
              vErrors = [err13];
            } else {
              vErrors.push(err13);
            }
            errors++;
          }
          if (data.authorizationRef === undefined) {
            const err14 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "authorizationRef" },
              message: "must have required property '" + "authorizationRef" + "'",
            };
            if (vErrors === null) {
              vErrors = [err14];
            } else {
              vErrors.push(err14);
            }
            errors++;
          }
          if (data.approvalId === undefined) {
            const err15 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "approvalId" },
              message: "must have required property '" + "approvalId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err15];
            } else {
              vErrors.push(err15);
            }
            errors++;
          }
          if (data.operationKey === undefined) {
            const err16 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "operationKey" },
              message: "must have required property '" + "operationKey" + "'",
            };
            if (vErrors === null) {
              vErrors = [err16];
            } else {
              vErrors.push(err16);
            }
            errors++;
          }
          if (data.stepId === undefined) {
            const err17 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "stepId" },
              message: "must have required property '" + "stepId" + "'",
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
                key1 === "scope" ||
                key1 === "authorizationRef" ||
                key1 === "approvalId" ||
                key1 === "operationKey" ||
                key1 === "stepId"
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
            if ("attach" !== data.variant) {
              const err19 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/1/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "attach" },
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
          if (data.scope !== undefined) {
            if (
              !validate40(data.scope, {
                instancePath: instancePath + "/scope",
                parentData: data,
                parentDataProperty: "scope",
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate40.errors : vErrors.concat(validate40.errors);
              errors = vErrors.length;
            }
          }
          if (data.authorizationRef !== undefined) {
            let data7 = data.authorizationRef;
            if (typeof data7 === "string") {
              if (!pattern4.test(data7)) {
                const err20 = {
                  instancePath: instancePath + "/authorizationRef",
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
                instancePath: instancePath + "/authorizationRef",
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
          if (data.approvalId !== undefined) {
            let data8 = data.approvalId;
            if (typeof data8 === "string") {
              if (!pattern4.test(data8)) {
                const err22 = {
                  instancePath: instancePath + "/approvalId",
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
                instancePath: instancePath + "/approvalId",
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
          if (data.operationKey !== undefined) {
            let data9 = data.operationKey;
            if (typeof data9 === "string") {
              if (!pattern4.test(data9)) {
                const err24 = {
                  instancePath: instancePath + "/operationKey",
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
                instancePath: instancePath + "/operationKey",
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
          if (data.stepId !== undefined) {
            let data10 = data.stepId;
            if (typeof data10 === "string") {
              if (!pattern4.test(data10)) {
                const err26 = {
                  instancePath: instancePath + "/stepId",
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
                instancePath: instancePath + "/stepId",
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
  validate64.errors = vErrors;
  evaluated0.props = props0;
  return errors === 0;
}
validate64.evaluated = { dynamicProps: true, dynamicItems: false };
export const validateRecipeText = validate76;
const schema169 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:human-desk:RecipeText:1",
  title: "RecipeText",
  $comment: "lifecycle: draft. The owning feature sets the final fields before it moves to published.",
  description:
    "Connector-authored instructions for a human step: goal, why a person is needed, how to remove the manual step in future, environment, single-line printable ASCII commands, https links, success criteria, known failure modes and what to report back. Prose fields forbid control and bidirectional characters; connector-approved HTTPS host allowlists and secret scanning run at runtime (see CHARTER.md).",
  type: "object",
  additionalProperties: false,
  required: ["goal", "whyHuman", "removal", "environment", "actions", "success", "failureModes", "reportBack"],
  properties: {
    goal: {
      type: "string",
      minLength: 1,
      maxLength: 500,
      pattern: "^[^\\u0000-\\u001F\\u007F-\\u009F\\u061C\\u200E\\u200F\\u2028-\\u202E\\u2066-\\u2069]+$",
    },
    whyHuman: {
      type: "string",
      minLength: 1,
      maxLength: 500,
      pattern: "^[^\\u0000-\\u001F\\u007F-\\u009F\\u061C\\u200E\\u200F\\u2028-\\u202E\\u2066-\\u2069]+$",
    },
    removal: {
      type: "string",
      minLength: 1,
      maxLength: 500,
      pattern: "^[^\\u0000-\\u001F\\u007F-\\u009F\\u061C\\u200E\\u200F\\u2028-\\u202E\\u2066-\\u2069]+$",
    },
    environment: {
      type: "object",
      additionalProperties: false,
      required: ["kind"],
      properties: {
        kind: { type: "string", enum: ["host_terminal", "browser", "both"] },
        workingDirectory: {
          type: "string",
          minLength: 1,
          maxLength: 512,
          pattern: "^[^\\u0000-\\u001F\\u007F-\\u009F\\u061C\\u200E\\u200F\\u2028-\\u202E\\u2066-\\u2069]+$",
        },
      },
    },
    actions: {
      type: "array",
      minItems: 1,
      maxItems: 32,
      items: {
        type: "object",
        discriminator: { propertyName: "variant" },
        oneOf: [
          {
            type: "object",
            additionalProperties: false,
            required: ["variant", "text"],
            properties: {
              variant: { const: "command" },
              text: {
                type: "string",
                minLength: 1,
                maxLength: 2048,
                pattern: "^[\\x21-\\x7E](?:[\\x20-\\x7E]{0,2046}[\\x21-\\x7E])?$",
              },
            },
          },
          {
            type: "object",
            additionalProperties: false,
            required: ["variant", "url", "what"],
            properties: {
              variant: { const: "visit" },
              url: {
                type: "string",
                format: "uri",
                maxLength: 2048,
                pattern: "^https://[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?(?::[0-9]{1,5})?(?:[/?#].*)?$",
              },
              what: {
                type: "string",
                minLength: 1,
                maxLength: 500,
                pattern: "^[^\\u0000-\\u001F\\u007F-\\u009F\\u061C\\u200E\\u200F\\u2028-\\u202E\\u2066-\\u2069]+$",
              },
            },
          },
        ],
      },
    },
    success: {
      type: "array",
      minItems: 1,
      maxItems: 16,
      items: {
        type: "string",
        minLength: 1,
        maxLength: 500,
        pattern: "^[^\\u0000-\\u001F\\u007F-\\u009F\\u061C\\u200E\\u200F\\u2028-\\u202E\\u2066-\\u2069]+$",
      },
    },
    failureModes: {
      type: "array",
      maxItems: 16,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["symptom", "meaning", "next"],
        properties: {
          symptom: {
            type: "string",
            minLength: 1,
            maxLength: 500,
            pattern: "^[^\\u0000-\\u001F\\u007F-\\u009F\\u061C\\u200E\\u200F\\u2028-\\u202E\\u2066-\\u2069]+$",
          },
          meaning: {
            type: "string",
            minLength: 1,
            maxLength: 500,
            pattern: "^[^\\u0000-\\u001F\\u007F-\\u009F\\u061C\\u200E\\u200F\\u2028-\\u202E\\u2066-\\u2069]+$",
          },
          next: {
            type: "string",
            minLength: 1,
            maxLength: 500,
            pattern: "^[^\\u0000-\\u001F\\u007F-\\u009F\\u061C\\u200E\\u200F\\u2028-\\u202E\\u2066-\\u2069]+$",
          },
        },
      },
    },
    reportBack: {
      type: "string",
      minLength: 1,
      maxLength: 500,
      pattern: "^[^\\u0000-\\u001F\\u007F-\\u009F\\u061C\\u200E\\u200F\\u2028-\\u202E\\u2066-\\u2069]+$",
    },
  },
};
function validate76(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:human-desk:RecipeText:1" */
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
    if (data.goal === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "goal" },
        message: "must have required property '" + "goal" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.whyHuman === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "whyHuman" },
        message: "must have required property '" + "whyHuman" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.removal === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "removal" },
        message: "must have required property '" + "removal" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.environment === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "environment" },
        message: "must have required property '" + "environment" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.actions === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "actions" },
        message: "must have required property '" + "actions" + "'",
      };
      if (vErrors === null) {
        vErrors = [err4];
      } else {
        vErrors.push(err4);
      }
      errors++;
    }
    if (data.success === undefined) {
      const err5 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "success" },
        message: "must have required property '" + "success" + "'",
      };
      if (vErrors === null) {
        vErrors = [err5];
      } else {
        vErrors.push(err5);
      }
      errors++;
    }
    if (data.failureModes === undefined) {
      const err6 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "failureModes" },
        message: "must have required property '" + "failureModes" + "'",
      };
      if (vErrors === null) {
        vErrors = [err6];
      } else {
        vErrors.push(err6);
      }
      errors++;
    }
    if (data.reportBack === undefined) {
      const err7 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "reportBack" },
        message: "must have required property '" + "reportBack" + "'",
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
          key0 === "goal" ||
          key0 === "whyHuman" ||
          key0 === "removal" ||
          key0 === "environment" ||
          key0 === "actions" ||
          key0 === "success" ||
          key0 === "failureModes" ||
          key0 === "reportBack"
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
    if (data.goal !== undefined) {
      let data0 = data.goal;
      if (typeof data0 === "string") {
        if (func1(data0) > 500) {
          const err9 = {
            instancePath: instancePath + "/goal",
            schemaPath: "#/properties/goal/maxLength",
            keyword: "maxLength",
            params: { limit: 500 },
            message: "must NOT have more than 500 characters",
          };
          if (vErrors === null) {
            vErrors = [err9];
          } else {
            vErrors.push(err9);
          }
          errors++;
        }
        if (func1(data0) < 1) {
          const err10 = {
            instancePath: instancePath + "/goal",
            schemaPath: "#/properties/goal/minLength",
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
        if (!pattern59.test(data0)) {
          const err11 = {
            instancePath: instancePath + "/goal",
            schemaPath: "#/properties/goal/pattern",
            keyword: "pattern",
            params: {
              pattern: "^[^\\u0000-\\u001F\\u007F-\\u009F\\u061C\\u200E\\u200F\\u2028-\\u202E\\u2066-\\u2069]+$",
            },
            message:
              'must match pattern "' +
              "^[^\\u0000-\\u001F\\u007F-\\u009F\\u061C\\u200E\\u200F\\u2028-\\u202E\\u2066-\\u2069]+$" +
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
          instancePath: instancePath + "/goal",
          schemaPath: "#/properties/goal/type",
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
    if (data.whyHuman !== undefined) {
      let data1 = data.whyHuman;
      if (typeof data1 === "string") {
        if (func1(data1) > 500) {
          const err13 = {
            instancePath: instancePath + "/whyHuman",
            schemaPath: "#/properties/whyHuman/maxLength",
            keyword: "maxLength",
            params: { limit: 500 },
            message: "must NOT have more than 500 characters",
          };
          if (vErrors === null) {
            vErrors = [err13];
          } else {
            vErrors.push(err13);
          }
          errors++;
        }
        if (func1(data1) < 1) {
          const err14 = {
            instancePath: instancePath + "/whyHuman",
            schemaPath: "#/properties/whyHuman/minLength",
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
        if (!pattern59.test(data1)) {
          const err15 = {
            instancePath: instancePath + "/whyHuman",
            schemaPath: "#/properties/whyHuman/pattern",
            keyword: "pattern",
            params: {
              pattern: "^[^\\u0000-\\u001F\\u007F-\\u009F\\u061C\\u200E\\u200F\\u2028-\\u202E\\u2066-\\u2069]+$",
            },
            message:
              'must match pattern "' +
              "^[^\\u0000-\\u001F\\u007F-\\u009F\\u061C\\u200E\\u200F\\u2028-\\u202E\\u2066-\\u2069]+$" +
              '"',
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
          instancePath: instancePath + "/whyHuman",
          schemaPath: "#/properties/whyHuman/type",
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
    if (data.removal !== undefined) {
      let data2 = data.removal;
      if (typeof data2 === "string") {
        if (func1(data2) > 500) {
          const err17 = {
            instancePath: instancePath + "/removal",
            schemaPath: "#/properties/removal/maxLength",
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
        if (func1(data2) < 1) {
          const err18 = {
            instancePath: instancePath + "/removal",
            schemaPath: "#/properties/removal/minLength",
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
        if (!pattern59.test(data2)) {
          const err19 = {
            instancePath: instancePath + "/removal",
            schemaPath: "#/properties/removal/pattern",
            keyword: "pattern",
            params: {
              pattern: "^[^\\u0000-\\u001F\\u007F-\\u009F\\u061C\\u200E\\u200F\\u2028-\\u202E\\u2066-\\u2069]+$",
            },
            message:
              'must match pattern "' +
              "^[^\\u0000-\\u001F\\u007F-\\u009F\\u061C\\u200E\\u200F\\u2028-\\u202E\\u2066-\\u2069]+$" +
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
          instancePath: instancePath + "/removal",
          schemaPath: "#/properties/removal/type",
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
    if (data.environment !== undefined) {
      let data3 = data.environment;
      if (data3 && typeof data3 == "object" && !Array.isArray(data3)) {
        if (data3.kind === undefined) {
          const err21 = {
            instancePath: instancePath + "/environment",
            schemaPath: "#/properties/environment/required",
            keyword: "required",
            params: { missingProperty: "kind" },
            message: "must have required property '" + "kind" + "'",
          };
          if (vErrors === null) {
            vErrors = [err21];
          } else {
            vErrors.push(err21);
          }
          errors++;
        }
        for (const key1 in data3) {
          if (!(key1 === "kind" || key1 === "workingDirectory")) {
            const err22 = {
              instancePath: instancePath + "/environment",
              schemaPath: "#/properties/environment/additionalProperties",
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
        if (data3.kind !== undefined) {
          let data4 = data3.kind;
          if (typeof data4 !== "string") {
            const err23 = {
              instancePath: instancePath + "/environment/kind",
              schemaPath: "#/properties/environment/properties/kind/type",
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
          if (!(data4 === "host_terminal" || data4 === "browser" || data4 === "both")) {
            const err24 = {
              instancePath: instancePath + "/environment/kind",
              schemaPath: "#/properties/environment/properties/kind/enum",
              keyword: "enum",
              params: { allowedValues: schema169.properties.environment.properties.kind.enum },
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
        if (data3.workingDirectory !== undefined) {
          let data5 = data3.workingDirectory;
          if (typeof data5 === "string") {
            if (func1(data5) > 512) {
              const err25 = {
                instancePath: instancePath + "/environment/workingDirectory",
                schemaPath: "#/properties/environment/properties/workingDirectory/maxLength",
                keyword: "maxLength",
                params: { limit: 512 },
                message: "must NOT have more than 512 characters",
              };
              if (vErrors === null) {
                vErrors = [err25];
              } else {
                vErrors.push(err25);
              }
              errors++;
            }
            if (func1(data5) < 1) {
              const err26 = {
                instancePath: instancePath + "/environment/workingDirectory",
                schemaPath: "#/properties/environment/properties/workingDirectory/minLength",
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
            if (!pattern59.test(data5)) {
              const err27 = {
                instancePath: instancePath + "/environment/workingDirectory",
                schemaPath: "#/properties/environment/properties/workingDirectory/pattern",
                keyword: "pattern",
                params: {
                  pattern: "^[^\\u0000-\\u001F\\u007F-\\u009F\\u061C\\u200E\\u200F\\u2028-\\u202E\\u2066-\\u2069]+$",
                },
                message:
                  'must match pattern "' +
                  "^[^\\u0000-\\u001F\\u007F-\\u009F\\u061C\\u200E\\u200F\\u2028-\\u202E\\u2066-\\u2069]+$" +
                  '"',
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
              instancePath: instancePath + "/environment/workingDirectory",
              schemaPath: "#/properties/environment/properties/workingDirectory/type",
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
          instancePath: instancePath + "/environment",
          schemaPath: "#/properties/environment/type",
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
    if (data.actions !== undefined) {
      let data6 = data.actions;
      if (Array.isArray(data6)) {
        if (data6.length > 32) {
          const err30 = {
            instancePath: instancePath + "/actions",
            schemaPath: "#/properties/actions/maxItems",
            keyword: "maxItems",
            params: { limit: 32 },
            message: "must NOT have more than 32 items",
          };
          if (vErrors === null) {
            vErrors = [err30];
          } else {
            vErrors.push(err30);
          }
          errors++;
        }
        if (data6.length < 1) {
          const err31 = {
            instancePath: instancePath + "/actions",
            schemaPath: "#/properties/actions/minItems",
            keyword: "minItems",
            params: { limit: 1 },
            message: "must NOT have fewer than 1 items",
          };
          if (vErrors === null) {
            vErrors = [err31];
          } else {
            vErrors.push(err31);
          }
          errors++;
        }
        const len0 = data6.length;
        for (let i0 = 0; i0 < len0; i0++) {
          let data7 = data6[i0];
          if (data7 && typeof data7 == "object" && !Array.isArray(data7)) {
            const tag0 = data7.variant;
            if (typeof tag0 == "string") {
              if (tag0 === "command") {
                if (data7 && typeof data7 == "object" && !Array.isArray(data7)) {
                  if (data7.variant === undefined) {
                    const err32 = {
                      instancePath: instancePath + "/actions/" + i0,
                      schemaPath: "#/properties/actions/items/oneOf/0/required",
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
                  if (data7.text === undefined) {
                    const err33 = {
                      instancePath: instancePath + "/actions/" + i0,
                      schemaPath: "#/properties/actions/items/oneOf/0/required",
                      keyword: "required",
                      params: { missingProperty: "text" },
                      message: "must have required property '" + "text" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err33];
                    } else {
                      vErrors.push(err33);
                    }
                    errors++;
                  }
                  for (const key2 in data7) {
                    if (!(key2 === "variant" || key2 === "text")) {
                      const err34 = {
                        instancePath: instancePath + "/actions/" + i0,
                        schemaPath: "#/properties/actions/items/oneOf/0/additionalProperties",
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
                  if (data7.variant !== undefined) {
                    if ("command" !== data7.variant) {
                      const err35 = {
                        instancePath: instancePath + "/actions/" + i0 + "/variant",
                        schemaPath: "#/properties/actions/items/oneOf/0/properties/variant/const",
                        keyword: "const",
                        params: { allowedValue: "command" },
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
                  if (data7.text !== undefined) {
                    let data9 = data7.text;
                    if (typeof data9 === "string") {
                      if (func1(data9) > 2048) {
                        const err36 = {
                          instancePath: instancePath + "/actions/" + i0 + "/text",
                          schemaPath: "#/properties/actions/items/oneOf/0/properties/text/maxLength",
                          keyword: "maxLength",
                          params: { limit: 2048 },
                          message: "must NOT have more than 2048 characters",
                        };
                        if (vErrors === null) {
                          vErrors = [err36];
                        } else {
                          vErrors.push(err36);
                        }
                        errors++;
                      }
                      if (func1(data9) < 1) {
                        const err37 = {
                          instancePath: instancePath + "/actions/" + i0 + "/text",
                          schemaPath: "#/properties/actions/items/oneOf/0/properties/text/minLength",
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
                      if (!pattern84.test(data9)) {
                        const err38 = {
                          instancePath: instancePath + "/actions/" + i0 + "/text",
                          schemaPath: "#/properties/actions/items/oneOf/0/properties/text/pattern",
                          keyword: "pattern",
                          params: { pattern: "^[\\x21-\\x7E](?:[\\x20-\\x7E]{0,2046}[\\x21-\\x7E])?$" },
                          message:
                            'must match pattern "' + "^[\\x21-\\x7E](?:[\\x20-\\x7E]{0,2046}[\\x21-\\x7E])?$" + '"',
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
                        instancePath: instancePath + "/actions/" + i0 + "/text",
                        schemaPath: "#/properties/actions/items/oneOf/0/properties/text/type",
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
                } else {
                  const err40 = {
                    instancePath: instancePath + "/actions/" + i0,
                    schemaPath: "#/properties/actions/items/oneOf/0/type",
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
                var props0 = true;
              } else if (tag0 === "visit") {
                if (data7 && typeof data7 == "object" && !Array.isArray(data7)) {
                  if (data7.variant === undefined) {
                    const err41 = {
                      instancePath: instancePath + "/actions/" + i0,
                      schemaPath: "#/properties/actions/items/oneOf/1/required",
                      keyword: "required",
                      params: { missingProperty: "variant" },
                      message: "must have required property '" + "variant" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err41];
                    } else {
                      vErrors.push(err41);
                    }
                    errors++;
                  }
                  if (data7.url === undefined) {
                    const err42 = {
                      instancePath: instancePath + "/actions/" + i0,
                      schemaPath: "#/properties/actions/items/oneOf/1/required",
                      keyword: "required",
                      params: { missingProperty: "url" },
                      message: "must have required property '" + "url" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err42];
                    } else {
                      vErrors.push(err42);
                    }
                    errors++;
                  }
                  if (data7.what === undefined) {
                    const err43 = {
                      instancePath: instancePath + "/actions/" + i0,
                      schemaPath: "#/properties/actions/items/oneOf/1/required",
                      keyword: "required",
                      params: { missingProperty: "what" },
                      message: "must have required property '" + "what" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err43];
                    } else {
                      vErrors.push(err43);
                    }
                    errors++;
                  }
                  for (const key3 in data7) {
                    if (!(key3 === "variant" || key3 === "url" || key3 === "what")) {
                      const err44 = {
                        instancePath: instancePath + "/actions/" + i0,
                        schemaPath: "#/properties/actions/items/oneOf/1/additionalProperties",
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
                  if (data7.variant !== undefined) {
                    if ("visit" !== data7.variant) {
                      const err45 = {
                        instancePath: instancePath + "/actions/" + i0 + "/variant",
                        schemaPath: "#/properties/actions/items/oneOf/1/properties/variant/const",
                        keyword: "const",
                        params: { allowedValue: "visit" },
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
                  if (data7.url !== undefined) {
                    let data11 = data7.url;
                    if (typeof data11 === "string") {
                      if (func1(data11) > 2048) {
                        const err46 = {
                          instancePath: instancePath + "/actions/" + i0 + "/url",
                          schemaPath: "#/properties/actions/items/oneOf/1/properties/url/maxLength",
                          keyword: "maxLength",
                          params: { limit: 2048 },
                          message: "must NOT have more than 2048 characters",
                        };
                        if (vErrors === null) {
                          vErrors = [err46];
                        } else {
                          vErrors.push(err46);
                        }
                        errors++;
                      }
                      if (!pattern85.test(data11)) {
                        const err47 = {
                          instancePath: instancePath + "/actions/" + i0 + "/url",
                          schemaPath: "#/properties/actions/items/oneOf/1/properties/url/pattern",
                          keyword: "pattern",
                          params: {
                            pattern: "^https://[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?(?::[0-9]{1,5})?(?:[/?#].*)?$",
                          },
                          message:
                            'must match pattern "' +
                            "^https://[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?(?::[0-9]{1,5})?(?:[/?#].*)?$" +
                            '"',
                        };
                        if (vErrors === null) {
                          vErrors = [err47];
                        } else {
                          vErrors.push(err47);
                        }
                        errors++;
                      }
                      if (!formats20(data11)) {
                        const err48 = {
                          instancePath: instancePath + "/actions/" + i0 + "/url",
                          schemaPath: "#/properties/actions/items/oneOf/1/properties/url/format",
                          keyword: "format",
                          params: { format: "uri" },
                          message: 'must match format "' + "uri" + '"',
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
                        instancePath: instancePath + "/actions/" + i0 + "/url",
                        schemaPath: "#/properties/actions/items/oneOf/1/properties/url/type",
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
                  if (data7.what !== undefined) {
                    let data12 = data7.what;
                    if (typeof data12 === "string") {
                      if (func1(data12) > 500) {
                        const err50 = {
                          instancePath: instancePath + "/actions/" + i0 + "/what",
                          schemaPath: "#/properties/actions/items/oneOf/1/properties/what/maxLength",
                          keyword: "maxLength",
                          params: { limit: 500 },
                          message: "must NOT have more than 500 characters",
                        };
                        if (vErrors === null) {
                          vErrors = [err50];
                        } else {
                          vErrors.push(err50);
                        }
                        errors++;
                      }
                      if (func1(data12) < 1) {
                        const err51 = {
                          instancePath: instancePath + "/actions/" + i0 + "/what",
                          schemaPath: "#/properties/actions/items/oneOf/1/properties/what/minLength",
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
                      if (!pattern59.test(data12)) {
                        const err52 = {
                          instancePath: instancePath + "/actions/" + i0 + "/what",
                          schemaPath: "#/properties/actions/items/oneOf/1/properties/what/pattern",
                          keyword: "pattern",
                          params: {
                            pattern:
                              "^[^\\u0000-\\u001F\\u007F-\\u009F\\u061C\\u200E\\u200F\\u2028-\\u202E\\u2066-\\u2069]+$",
                          },
                          message:
                            'must match pattern "' +
                            "^[^\\u0000-\\u001F\\u007F-\\u009F\\u061C\\u200E\\u200F\\u2028-\\u202E\\u2066-\\u2069]+$" +
                            '"',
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
                        instancePath: instancePath + "/actions/" + i0 + "/what",
                        schemaPath: "#/properties/actions/items/oneOf/1/properties/what/type",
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
                    instancePath: instancePath + "/actions/" + i0,
                    schemaPath: "#/properties/actions/items/oneOf/1/type",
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
                if (props0 !== true) {
                  props0 = true;
                }
              } else {
                const err55 = {
                  instancePath: instancePath + "/actions/" + i0,
                  schemaPath: "#/properties/actions/items/discriminator",
                  keyword: "discriminator",
                  params: { error: "mapping", tag: "variant", tagValue: tag0 },
                  message: 'value of tag "variant" must be in oneOf',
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
                instancePath: instancePath + "/actions/" + i0,
                schemaPath: "#/properties/actions/items/discriminator",
                keyword: "discriminator",
                params: { error: "tag", tag: "variant", tagValue: tag0 },
                message: 'tag "variant" must be string',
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
              instancePath: instancePath + "/actions/" + i0,
              schemaPath: "#/properties/actions/items/type",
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
        }
      } else {
        const err58 = {
          instancePath: instancePath + "/actions",
          schemaPath: "#/properties/actions/type",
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
    if (data.success !== undefined) {
      let data13 = data.success;
      if (Array.isArray(data13)) {
        if (data13.length > 16) {
          const err59 = {
            instancePath: instancePath + "/success",
            schemaPath: "#/properties/success/maxItems",
            keyword: "maxItems",
            params: { limit: 16 },
            message: "must NOT have more than 16 items",
          };
          if (vErrors === null) {
            vErrors = [err59];
          } else {
            vErrors.push(err59);
          }
          errors++;
        }
        if (data13.length < 1) {
          const err60 = {
            instancePath: instancePath + "/success",
            schemaPath: "#/properties/success/minItems",
            keyword: "minItems",
            params: { limit: 1 },
            message: "must NOT have fewer than 1 items",
          };
          if (vErrors === null) {
            vErrors = [err60];
          } else {
            vErrors.push(err60);
          }
          errors++;
        }
        const len1 = data13.length;
        for (let i1 = 0; i1 < len1; i1++) {
          let data14 = data13[i1];
          if (typeof data14 === "string") {
            if (func1(data14) > 500) {
              const err61 = {
                instancePath: instancePath + "/success/" + i1,
                schemaPath: "#/properties/success/items/maxLength",
                keyword: "maxLength",
                params: { limit: 500 },
                message: "must NOT have more than 500 characters",
              };
              if (vErrors === null) {
                vErrors = [err61];
              } else {
                vErrors.push(err61);
              }
              errors++;
            }
            if (func1(data14) < 1) {
              const err62 = {
                instancePath: instancePath + "/success/" + i1,
                schemaPath: "#/properties/success/items/minLength",
                keyword: "minLength",
                params: { limit: 1 },
                message: "must NOT have fewer than 1 characters",
              };
              if (vErrors === null) {
                vErrors = [err62];
              } else {
                vErrors.push(err62);
              }
              errors++;
            }
            if (!pattern59.test(data14)) {
              const err63 = {
                instancePath: instancePath + "/success/" + i1,
                schemaPath: "#/properties/success/items/pattern",
                keyword: "pattern",
                params: {
                  pattern: "^[^\\u0000-\\u001F\\u007F-\\u009F\\u061C\\u200E\\u200F\\u2028-\\u202E\\u2066-\\u2069]+$",
                },
                message:
                  'must match pattern "' +
                  "^[^\\u0000-\\u001F\\u007F-\\u009F\\u061C\\u200E\\u200F\\u2028-\\u202E\\u2066-\\u2069]+$" +
                  '"',
              };
              if (vErrors === null) {
                vErrors = [err63];
              } else {
                vErrors.push(err63);
              }
              errors++;
            }
          } else {
            const err64 = {
              instancePath: instancePath + "/success/" + i1,
              schemaPath: "#/properties/success/items/type",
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
        }
      } else {
        const err65 = {
          instancePath: instancePath + "/success",
          schemaPath: "#/properties/success/type",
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
    if (data.failureModes !== undefined) {
      let data15 = data.failureModes;
      if (Array.isArray(data15)) {
        if (data15.length > 16) {
          const err66 = {
            instancePath: instancePath + "/failureModes",
            schemaPath: "#/properties/failureModes/maxItems",
            keyword: "maxItems",
            params: { limit: 16 },
            message: "must NOT have more than 16 items",
          };
          if (vErrors === null) {
            vErrors = [err66];
          } else {
            vErrors.push(err66);
          }
          errors++;
        }
        const len2 = data15.length;
        for (let i2 = 0; i2 < len2; i2++) {
          let data16 = data15[i2];
          if (data16 && typeof data16 == "object" && !Array.isArray(data16)) {
            if (data16.symptom === undefined) {
              const err67 = {
                instancePath: instancePath + "/failureModes/" + i2,
                schemaPath: "#/properties/failureModes/items/required",
                keyword: "required",
                params: { missingProperty: "symptom" },
                message: "must have required property '" + "symptom" + "'",
              };
              if (vErrors === null) {
                vErrors = [err67];
              } else {
                vErrors.push(err67);
              }
              errors++;
            }
            if (data16.meaning === undefined) {
              const err68 = {
                instancePath: instancePath + "/failureModes/" + i2,
                schemaPath: "#/properties/failureModes/items/required",
                keyword: "required",
                params: { missingProperty: "meaning" },
                message: "must have required property '" + "meaning" + "'",
              };
              if (vErrors === null) {
                vErrors = [err68];
              } else {
                vErrors.push(err68);
              }
              errors++;
            }
            if (data16.next === undefined) {
              const err69 = {
                instancePath: instancePath + "/failureModes/" + i2,
                schemaPath: "#/properties/failureModes/items/required",
                keyword: "required",
                params: { missingProperty: "next" },
                message: "must have required property '" + "next" + "'",
              };
              if (vErrors === null) {
                vErrors = [err69];
              } else {
                vErrors.push(err69);
              }
              errors++;
            }
            for (const key4 in data16) {
              if (!(key4 === "symptom" || key4 === "meaning" || key4 === "next")) {
                const err70 = {
                  instancePath: instancePath + "/failureModes/" + i2,
                  schemaPath: "#/properties/failureModes/items/additionalProperties",
                  keyword: "additionalProperties",
                  params: { additionalProperty: key4 },
                  message: "must NOT have additional properties",
                };
                if (vErrors === null) {
                  vErrors = [err70];
                } else {
                  vErrors.push(err70);
                }
                errors++;
              }
            }
            if (data16.symptom !== undefined) {
              let data17 = data16.symptom;
              if (typeof data17 === "string") {
                if (func1(data17) > 500) {
                  const err71 = {
                    instancePath: instancePath + "/failureModes/" + i2 + "/symptom",
                    schemaPath: "#/properties/failureModes/items/properties/symptom/maxLength",
                    keyword: "maxLength",
                    params: { limit: 500 },
                    message: "must NOT have more than 500 characters",
                  };
                  if (vErrors === null) {
                    vErrors = [err71];
                  } else {
                    vErrors.push(err71);
                  }
                  errors++;
                }
                if (func1(data17) < 1) {
                  const err72 = {
                    instancePath: instancePath + "/failureModes/" + i2 + "/symptom",
                    schemaPath: "#/properties/failureModes/items/properties/symptom/minLength",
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
                if (!pattern59.test(data17)) {
                  const err73 = {
                    instancePath: instancePath + "/failureModes/" + i2 + "/symptom",
                    schemaPath: "#/properties/failureModes/items/properties/symptom/pattern",
                    keyword: "pattern",
                    params: {
                      pattern:
                        "^[^\\u0000-\\u001F\\u007F-\\u009F\\u061C\\u200E\\u200F\\u2028-\\u202E\\u2066-\\u2069]+$",
                    },
                    message:
                      'must match pattern "' +
                      "^[^\\u0000-\\u001F\\u007F-\\u009F\\u061C\\u200E\\u200F\\u2028-\\u202E\\u2066-\\u2069]+$" +
                      '"',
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
                  instancePath: instancePath + "/failureModes/" + i2 + "/symptom",
                  schemaPath: "#/properties/failureModes/items/properties/symptom/type",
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
            if (data16.meaning !== undefined) {
              let data18 = data16.meaning;
              if (typeof data18 === "string") {
                if (func1(data18) > 500) {
                  const err75 = {
                    instancePath: instancePath + "/failureModes/" + i2 + "/meaning",
                    schemaPath: "#/properties/failureModes/items/properties/meaning/maxLength",
                    keyword: "maxLength",
                    params: { limit: 500 },
                    message: "must NOT have more than 500 characters",
                  };
                  if (vErrors === null) {
                    vErrors = [err75];
                  } else {
                    vErrors.push(err75);
                  }
                  errors++;
                }
                if (func1(data18) < 1) {
                  const err76 = {
                    instancePath: instancePath + "/failureModes/" + i2 + "/meaning",
                    schemaPath: "#/properties/failureModes/items/properties/meaning/minLength",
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
                if (!pattern59.test(data18)) {
                  const err77 = {
                    instancePath: instancePath + "/failureModes/" + i2 + "/meaning",
                    schemaPath: "#/properties/failureModes/items/properties/meaning/pattern",
                    keyword: "pattern",
                    params: {
                      pattern:
                        "^[^\\u0000-\\u001F\\u007F-\\u009F\\u061C\\u200E\\u200F\\u2028-\\u202E\\u2066-\\u2069]+$",
                    },
                    message:
                      'must match pattern "' +
                      "^[^\\u0000-\\u001F\\u007F-\\u009F\\u061C\\u200E\\u200F\\u2028-\\u202E\\u2066-\\u2069]+$" +
                      '"',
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
                  instancePath: instancePath + "/failureModes/" + i2 + "/meaning",
                  schemaPath: "#/properties/failureModes/items/properties/meaning/type",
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
            if (data16.next !== undefined) {
              let data19 = data16.next;
              if (typeof data19 === "string") {
                if (func1(data19) > 500) {
                  const err79 = {
                    instancePath: instancePath + "/failureModes/" + i2 + "/next",
                    schemaPath: "#/properties/failureModes/items/properties/next/maxLength",
                    keyword: "maxLength",
                    params: { limit: 500 },
                    message: "must NOT have more than 500 characters",
                  };
                  if (vErrors === null) {
                    vErrors = [err79];
                  } else {
                    vErrors.push(err79);
                  }
                  errors++;
                }
                if (func1(data19) < 1) {
                  const err80 = {
                    instancePath: instancePath + "/failureModes/" + i2 + "/next",
                    schemaPath: "#/properties/failureModes/items/properties/next/minLength",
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
                if (!pattern59.test(data19)) {
                  const err81 = {
                    instancePath: instancePath + "/failureModes/" + i2 + "/next",
                    schemaPath: "#/properties/failureModes/items/properties/next/pattern",
                    keyword: "pattern",
                    params: {
                      pattern:
                        "^[^\\u0000-\\u001F\\u007F-\\u009F\\u061C\\u200E\\u200F\\u2028-\\u202E\\u2066-\\u2069]+$",
                    },
                    message:
                      'must match pattern "' +
                      "^[^\\u0000-\\u001F\\u007F-\\u009F\\u061C\\u200E\\u200F\\u2028-\\u202E\\u2066-\\u2069]+$" +
                      '"',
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
                  instancePath: instancePath + "/failureModes/" + i2 + "/next",
                  schemaPath: "#/properties/failureModes/items/properties/next/type",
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
              instancePath: instancePath + "/failureModes/" + i2,
              schemaPath: "#/properties/failureModes/items/type",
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
      } else {
        const err84 = {
          instancePath: instancePath + "/failureModes",
          schemaPath: "#/properties/failureModes/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err84];
        } else {
          vErrors.push(err84);
        }
        errors++;
      }
    }
    if (data.reportBack !== undefined) {
      let data20 = data.reportBack;
      if (typeof data20 === "string") {
        if (func1(data20) > 500) {
          const err85 = {
            instancePath: instancePath + "/reportBack",
            schemaPath: "#/properties/reportBack/maxLength",
            keyword: "maxLength",
            params: { limit: 500 },
            message: "must NOT have more than 500 characters",
          };
          if (vErrors === null) {
            vErrors = [err85];
          } else {
            vErrors.push(err85);
          }
          errors++;
        }
        if (func1(data20) < 1) {
          const err86 = {
            instancePath: instancePath + "/reportBack",
            schemaPath: "#/properties/reportBack/minLength",
            keyword: "minLength",
            params: { limit: 1 },
            message: "must NOT have fewer than 1 characters",
          };
          if (vErrors === null) {
            vErrors = [err86];
          } else {
            vErrors.push(err86);
          }
          errors++;
        }
        if (!pattern59.test(data20)) {
          const err87 = {
            instancePath: instancePath + "/reportBack",
            schemaPath: "#/properties/reportBack/pattern",
            keyword: "pattern",
            params: {
              pattern: "^[^\\u0000-\\u001F\\u007F-\\u009F\\u061C\\u200E\\u200F\\u2028-\\u202E\\u2066-\\u2069]+$",
            },
            message:
              'must match pattern "' +
              "^[^\\u0000-\\u001F\\u007F-\\u009F\\u061C\\u200E\\u200F\\u2028-\\u202E\\u2066-\\u2069]+$" +
              '"',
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
          instancePath: instancePath + "/reportBack",
          schemaPath: "#/properties/reportBack/type",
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
  validate76.errors = vErrors;
  return errors === 0;
}
validate76.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateRecordReportReceipt = validate77;
const schema170 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:human-desk:RecordReportReceipt:1",
  title: "RecordReportReceipt",
  $comment: "lifecycle: draft. The owning feature sets the final fields before it moves to published.",
  description:
    "The stored judgment. Allocate reportSeq consecutively from one in judgment order for this step. A replay returns the original disposition and reportSeq. The workflow keeps the highest reportSeq it has handled, also across runs. A higher one is new, even when an earlier answer was lost. Any other is a redelivery and never starts a second verification. Only an accepted report starts verification.",
  type: "object",
  additionalProperties: false,
  required: ["disposition", "reportSeq"],
  properties: {
    disposition: { type: "string", enum: ["accepted", "report_while_checking"] },
    reportSeq: { type: "integer", minimum: 1, maximum: 9007199254740991 },
  },
};
function validate77(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:human-desk:RecordReportReceipt:1" */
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
    if (data.disposition === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "disposition" },
        message: "must have required property '" + "disposition" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.reportSeq === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "reportSeq" },
        message: "must have required property '" + "reportSeq" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "disposition" || key0 === "reportSeq")) {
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
    if (data.disposition !== undefined) {
      let data0 = data.disposition;
      if (typeof data0 !== "string") {
        const err3 = {
          instancePath: instancePath + "/disposition",
          schemaPath: "#/properties/disposition/type",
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
      if (!(data0 === "accepted" || data0 === "report_while_checking")) {
        const err4 = {
          instancePath: instancePath + "/disposition",
          schemaPath: "#/properties/disposition/enum",
          keyword: "enum",
          params: { allowedValues: schema170.properties.disposition.enum },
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
    if (data.reportSeq !== undefined) {
      let data1 = data.reportSeq;
      if (!(typeof data1 == "number" && !(data1 % 1) && !isNaN(data1) && isFinite(data1))) {
        const err5 = {
          instancePath: instancePath + "/reportSeq",
          schemaPath: "#/properties/reportSeq/type",
          keyword: "type",
          params: { type: "integer" },
          message: "must be integer",
        };
        if (vErrors === null) {
          vErrors = [err5];
        } else {
          vErrors.push(err5);
        }
        errors++;
      }
      if (typeof data1 == "number" && isFinite(data1)) {
        if (data1 > 9007199254740991 || isNaN(data1)) {
          const err6 = {
            instancePath: instancePath + "/reportSeq",
            schemaPath: "#/properties/reportSeq/maximum",
            keyword: "maximum",
            params: { comparison: "<=", limit: 9007199254740991 },
            message: "must be <= 9007199254740991",
          };
          if (vErrors === null) {
            vErrors = [err6];
          } else {
            vErrors.push(err6);
          }
          errors++;
        }
        if (data1 < 1 || isNaN(data1)) {
          const err7 = {
            instancePath: instancePath + "/reportSeq",
            schemaPath: "#/properties/reportSeq/minimum",
            keyword: "minimum",
            params: { comparison: ">=", limit: 1 },
            message: "must be >= 1",
          };
          if (vErrors === null) {
            vErrors = [err7];
          } else {
            vErrors.push(err7);
          }
          errors++;
        }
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
  validate77.errors = vErrors;
  return errors === 0;
}
validate77.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateRecordReportRequest = validate78;
const schema171 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:human-desk:RecordReportRequest:1",
  title: "RecordReportRequest",
  $comment: "lifecycle: draft. The owning feature sets the final fields before it moves to published.",
  description:
    "Under the step row lock, store the proposed disposition on the first judgment of a report. For a repeated reportId in the same project and step, return the stored disposition and reportSeq, regardless of the proposed disposition. Return IDEMPOTENCY_CONFLICT only if the reportId belongs to another project or step. Only the report route and recordStep mark late reports.",
  type: "object",
  additionalProperties: false,
  required: ["projectId", "stepId", "reportId", "disposition"],
  properties: {
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    stepId: { $ref: "urn:factory:common:Id:1" },
    reportId: { $ref: "urn:factory:common:Id:1" },
    disposition: { type: "string", enum: ["accepted", "report_while_checking"] },
  },
};
function validate78(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:human-desk:RecordReportRequest:1" */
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
    if (data.stepId === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "stepId" },
        message: "must have required property '" + "stepId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.reportId === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "reportId" },
        message: "must have required property '" + "reportId" + "'",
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
      if (!(key0 === "projectId" || key0 === "stepId" || key0 === "reportId" || key0 === "disposition")) {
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
    if (data.stepId !== undefined) {
      let data1 = data.stepId;
      if (typeof data1 === "string") {
        if (!pattern4.test(data1)) {
          const err7 = {
            instancePath: instancePath + "/stepId",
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
          instancePath: instancePath + "/stepId",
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
    if (data.reportId !== undefined) {
      let data2 = data.reportId;
      if (typeof data2 === "string") {
        if (!pattern4.test(data2)) {
          const err9 = {
            instancePath: instancePath + "/reportId",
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
          instancePath: instancePath + "/reportId",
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
    if (data.disposition !== undefined) {
      let data3 = data.disposition;
      if (typeof data3 !== "string") {
        const err11 = {
          instancePath: instancePath + "/disposition",
          schemaPath: "#/properties/disposition/type",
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
      if (!(data3 === "accepted" || data3 === "report_while_checking")) {
        const err12 = {
          instancePath: instancePath + "/disposition",
          schemaPath: "#/properties/disposition/enum",
          keyword: "enum",
          params: { allowedValues: schema171.properties.disposition.enum },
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
  validate78.errors = vErrors;
  return errors === 0;
}
validate78.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateRecordStepReceipt = validate79;
const schema175 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:human-desk:RecordStepReceipt:1",
  title: "RecordStepReceipt",
  $comment: "lifecycle: draft. The owning feature sets the final fields before it moves to published.",
  description:
    "The committed fact, number of remaining waiters notified and time of closure. Later reports never change this receipt.",
  type: "object",
  additionalProperties: false,
  required: ["stepId", "factRef", "notifiedWaiters", "recordedAt"],
  properties: {
    stepId: { $ref: "urn:factory:common:Id:1" },
    factRef: { $ref: "urn:factory:common:Id:1" },
    notifiedWaiters: { type: "integer", minimum: 0, maximum: 9007199254740991 },
    recordedAt: { $ref: "urn:factory:common:Instant:1" },
  },
};
function validate79(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:human-desk:RecordStepReceipt:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate79.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (data && typeof data == "object" && !Array.isArray(data)) {
    if (data.stepId === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "stepId" },
        message: "must have required property '" + "stepId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.factRef === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "factRef" },
        message: "must have required property '" + "factRef" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.notifiedWaiters === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "notifiedWaiters" },
        message: "must have required property '" + "notifiedWaiters" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.recordedAt === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "recordedAt" },
        message: "must have required property '" + "recordedAt" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "stepId" || key0 === "factRef" || key0 === "notifiedWaiters" || key0 === "recordedAt")) {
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
    if (data.stepId !== undefined) {
      let data0 = data.stepId;
      if (typeof data0 === "string") {
        if (!pattern4.test(data0)) {
          const err5 = {
            instancePath: instancePath + "/stepId",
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
          instancePath: instancePath + "/stepId",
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
    if (data.factRef !== undefined) {
      let data1 = data.factRef;
      if (typeof data1 === "string") {
        if (!pattern4.test(data1)) {
          const err7 = {
            instancePath: instancePath + "/factRef",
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
          instancePath: instancePath + "/factRef",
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
    if (data.notifiedWaiters !== undefined) {
      let data2 = data.notifiedWaiters;
      if (!(typeof data2 == "number" && !(data2 % 1) && !isNaN(data2) && isFinite(data2))) {
        const err9 = {
          instancePath: instancePath + "/notifiedWaiters",
          schemaPath: "#/properties/notifiedWaiters/type",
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
      if (typeof data2 == "number" && isFinite(data2)) {
        if (data2 > 9007199254740991 || isNaN(data2)) {
          const err10 = {
            instancePath: instancePath + "/notifiedWaiters",
            schemaPath: "#/properties/notifiedWaiters/maximum",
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
        if (data2 < 0 || isNaN(data2)) {
          const err11 = {
            instancePath: instancePath + "/notifiedWaiters",
            schemaPath: "#/properties/notifiedWaiters/minimum",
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
    if (data.recordedAt !== undefined) {
      let data3 = data.recordedAt;
      if (typeof data3 === "string") {
        if (!pattern8.test(data3)) {
          const err12 = {
            instancePath: instancePath + "/recordedAt",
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
        if (!formats0(data3)) {
          const err13 = {
            instancePath: instancePath + "/recordedAt",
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
          instancePath: instancePath + "/recordedAt",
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
  validate79.errors = vErrors;
  return errors === 0;
}
validate79.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateRecordStepRequest = validate80;
const schema179 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:human-desk:RecordStepRequest:1",
  title: "RecordStepRequest",
  $comment: "lifecycle: draft. The owning feature sets the final fields before it moves to published.",
  description:
    "Commit the final fact and enqueue one closing signal per remaining waiter in one transaction keyed by (scope.projectId, workflowId, effectSeq). Bind workflowId, stepId and outcome.stepId to one step. Under the step row lock shared with joins, withdrawals and reports, mark every stored report without a workflow judgment as late_report and enqueue its post in the same transaction. Use the report's committed publication keys so retries post it exactly once. The workflow posts only the reports it judged. Require a stored owner decline for owner_cancelled or a last withdrawal with no remaining waiters for item_cancelled. For done, resolve verificationEvidenceRef to a stored met observation for this project and step or refuse with UNVERIFIED_CLOSING_EVIDENCE.",
  type: "object",
  additionalProperties: false,
  required: ["workflowId", "effectSeq", "stepId", "scope", "outcome"],
  properties: {
    workflowId: { type: "string", pattern: "^hs/[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
    effectSeq: { type: "integer", minimum: 1, maximum: 9007199254740991 },
    stepId: { $ref: "urn:factory:common:Id:1" },
    scope: { $ref: "urn:factory:common:Scope:1" },
    outcome: { $ref: "urn:factory:human-desk:VerifiedHumanOutcome:1" },
  },
};
const pattern153 = new RegExp("^hs/[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$", "u");
function validate80(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:human-desk:RecordStepRequest:1" */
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
    if (data.workflowId === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "workflowId" },
        message: "must have required property '" + "workflowId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.effectSeq === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "effectSeq" },
        message: "must have required property '" + "effectSeq" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.stepId === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "stepId" },
        message: "must have required property '" + "stepId" + "'",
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
        !(key0 === "workflowId" || key0 === "effectSeq" || key0 === "stepId" || key0 === "scope" || key0 === "outcome")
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
    if (data.workflowId !== undefined) {
      let data0 = data.workflowId;
      if (typeof data0 === "string") {
        if (!pattern153.test(data0)) {
          const err6 = {
            instancePath: instancePath + "/workflowId",
            schemaPath: "#/properties/workflowId/pattern",
            keyword: "pattern",
            params: { pattern: "^hs/[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
            message: 'must match pattern "' + "^hs/[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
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
          instancePath: instancePath + "/workflowId",
          schemaPath: "#/properties/workflowId/type",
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
    if (data.effectSeq !== undefined) {
      let data1 = data.effectSeq;
      if (!(typeof data1 == "number" && !(data1 % 1) && !isNaN(data1) && isFinite(data1))) {
        const err8 = {
          instancePath: instancePath + "/effectSeq",
          schemaPath: "#/properties/effectSeq/type",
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
      if (typeof data1 == "number" && isFinite(data1)) {
        if (data1 > 9007199254740991 || isNaN(data1)) {
          const err9 = {
            instancePath: instancePath + "/effectSeq",
            schemaPath: "#/properties/effectSeq/maximum",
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
        if (data1 < 1 || isNaN(data1)) {
          const err10 = {
            instancePath: instancePath + "/effectSeq",
            schemaPath: "#/properties/effectSeq/minimum",
            keyword: "minimum",
            params: { comparison: ">=", limit: 1 },
            message: "must be >= 1",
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
    if (data.stepId !== undefined) {
      let data2 = data.stepId;
      if (typeof data2 === "string") {
        if (!pattern4.test(data2)) {
          const err11 = {
            instancePath: instancePath + "/stepId",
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
          instancePath: instancePath + "/stepId",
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
    if (data.scope !== undefined) {
      if (
        !validate40(data.scope, {
          instancePath: instancePath + "/scope",
          parentData: data,
          parentDataProperty: "scope",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate40.errors : vErrors.concat(validate40.errors);
        errors = vErrors.length;
      }
    }
    if (data.outcome !== undefined) {
      if (
        !validate30(data.outcome, {
          instancePath: instancePath + "/outcome",
          parentData: data,
          parentDataProperty: "outcome",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate30.errors : vErrors.concat(validate30.errors);
        errors = vErrors.length;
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
  validate80.errors = vErrors;
  return errors === 0;
}
validate80.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateRemindSchedule = validate83;
const schema181 = {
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
const schema182 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:ScheduleDuration:1",
  title: "ScheduleDuration",
  description:
    "A positive compact settings duration of at least 1 millisecond and within safe integer milliseconds, used by schedule settings whose resolved millisecond values must stay within [1, MAX_SAFE_INTEGER].",
  type: "string",
  pattern:
    "^([1-9][0-9]{0,14}ms|[1-9][0-9]{0,11}s|[1-9][0-9]{0,9}m|[1-9][0-9]{0,7}h|[1-9][0-9]{0,6}d|[1-9][0-9]{0,5}mo)$",
};
const pattern155 = new RegExp(
  "^([1-9][0-9]{0,14}ms|[1-9][0-9]{0,11}s|[1-9][0-9]{0,9}m|[1-9][0-9]{0,7}h|[1-9][0-9]{0,6}d|[1-9][0-9]{0,5}mo)$",
  "u",
);
function validate83(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:human-desk:RemindSchedule:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate83.evaluated;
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
        if (!pattern155.test(data0)) {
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
  validate83.errors = vErrors;
  return errors === 0;
}
validate83.evaluated = { items: true, dynamicProps: false, dynamicItems: false };
export const validateStepNotificationReceipt = validate84;
const schema183 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:human-desk:StepNotificationReceipt:1",
  title: "StepNotificationReceipt",
  $comment: "lifecycle: draft. The owning feature sets the final fields before it moves to published.",
  description:
    "The notice ID and time sent to the desk for delivery. Only the broker can confirm delivery to the assignee.",
  type: "object",
  additionalProperties: false,
  required: ["notificationId", "sentAt"],
  properties: { notificationId: { $ref: "urn:factory:common:Id:1" }, sentAt: { $ref: "urn:factory:common:Instant:1" } },
};
function validate84(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:human-desk:StepNotificationReceipt:1" */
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
    if (data.notificationId === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "notificationId" },
        message: "must have required property '" + "notificationId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.sentAt === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "sentAt" },
        message: "must have required property '" + "sentAt" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "notificationId" || key0 === "sentAt")) {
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
    if (data.notificationId !== undefined) {
      let data0 = data.notificationId;
      if (typeof data0 === "string") {
        if (!pattern4.test(data0)) {
          const err3 = {
            instancePath: instancePath + "/notificationId",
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
          instancePath: instancePath + "/notificationId",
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
    if (data.sentAt !== undefined) {
      let data1 = data.sentAt;
      if (typeof data1 === "string") {
        if (!pattern8.test(data1)) {
          const err5 = {
            instancePath: instancePath + "/sentAt",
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
            instancePath: instancePath + "/sentAt",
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
          instancePath: instancePath + "/sentAt",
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
  validate84.errors = vErrors;
  return errors === 0;
}
validate84.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateStepNotificationRequest = validate85;
const schema186 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:human-desk:StepNotificationRequest:1",
  title: "StepNotificationRequest",
  $comment: "lifecycle: draft. The owning feature sets the final fields before it moves to published.",
  description:
    "Commit a notice for the stored assignee once per (stepId, noticeSeq). For instructions, diagnosis and verification_delayed, use the triggering observeStep result for this step. Resolve evidence against the project and step before rendering. An unavailable initial check means the current state is unknown. Reminders use stored instructions and outcomes use the committed closing fact. Delivery belongs to the broker.",
  type: "object",
  additionalProperties: false,
  required: ["stepId", "scope", "notice", "noticeSeq"],
  properties: {
    stepId: { $ref: "urn:factory:common:Id:1" },
    scope: { $ref: "urn:factory:common:Scope:1" },
    notice: { type: "string", enum: ["instructions", "reminder", "diagnosis", "verification_delayed", "outcome"] },
    noticeSeq: { type: "integer", minimum: 1, maximum: 9007199254740991 },
    observation: { $ref: "urn:factory:human-desk:ExternalObservation:1" },
  },
};
function validate85(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:human-desk:StepNotificationRequest:1" */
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
    if (data.stepId === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "stepId" },
        message: "must have required property '" + "stepId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.scope === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "scope" },
        message: "must have required property '" + "scope" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.notice === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "notice" },
        message: "must have required property '" + "notice" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.noticeSeq === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "noticeSeq" },
        message: "must have required property '" + "noticeSeq" + "'",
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
        !(key0 === "stepId" || key0 === "scope" || key0 === "notice" || key0 === "noticeSeq" || key0 === "observation")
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
    if (data.stepId !== undefined) {
      let data0 = data.stepId;
      if (typeof data0 === "string") {
        if (!pattern4.test(data0)) {
          const err5 = {
            instancePath: instancePath + "/stepId",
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
          instancePath: instancePath + "/stepId",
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
    if (data.scope !== undefined) {
      if (
        !validate40(data.scope, {
          instancePath: instancePath + "/scope",
          parentData: data,
          parentDataProperty: "scope",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate40.errors : vErrors.concat(validate40.errors);
        errors = vErrors.length;
      }
    }
    if (data.notice !== undefined) {
      let data2 = data.notice;
      if (typeof data2 !== "string") {
        const err7 = {
          instancePath: instancePath + "/notice",
          schemaPath: "#/properties/notice/type",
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
          data2 === "instructions" ||
          data2 === "reminder" ||
          data2 === "diagnosis" ||
          data2 === "verification_delayed" ||
          data2 === "outcome"
        )
      ) {
        const err8 = {
          instancePath: instancePath + "/notice",
          schemaPath: "#/properties/notice/enum",
          keyword: "enum",
          params: { allowedValues: schema186.properties.notice.enum },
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
    if (data.noticeSeq !== undefined) {
      let data3 = data.noticeSeq;
      if (!(typeof data3 == "number" && !(data3 % 1) && !isNaN(data3) && isFinite(data3))) {
        const err9 = {
          instancePath: instancePath + "/noticeSeq",
          schemaPath: "#/properties/noticeSeq/type",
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
            instancePath: instancePath + "/noticeSeq",
            schemaPath: "#/properties/noticeSeq/maximum",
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
        if (data3 < 1 || isNaN(data3)) {
          const err11 = {
            instancePath: instancePath + "/noticeSeq",
            schemaPath: "#/properties/noticeSeq/minimum",
            keyword: "minimum",
            params: { comparison: ">=", limit: 1 },
            message: "must be >= 1",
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
    if (data.observation !== undefined) {
      if (
        !validate24(data.observation, {
          instancePath: instancePath + "/observation",
          parentData: data,
          parentDataProperty: "observation",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate24.errors : vErrors.concat(validate24.errors);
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
  validate85.errors = vErrors;
  return errors === 0;
}
validate85.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateStepObservation = validate88;
const schema188 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:human-desk:StepObservation:1",
  title: "StepObservation",
  $comment: "lifecycle: draft. The owning feature sets the final fields before it moves to published.",
  description:
    "Result returned by SetupGuide.observe for a human step. Contains only closed check names, pass/fail status, validated identifiers and structured diagnoses; raw external responses are never included.",
  type: "object",
  discriminator: { propertyName: "variant" },
  oneOf: [
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "checks"],
      properties: {
        variant: { const: "met" },
        checks: {
          type: "array",
          minItems: 1,
          maxItems: 32,
          items: {
            type: "object",
            additionalProperties: false,
            required: ["name", "passed"],
            properties: {
              name: { type: "string", pattern: "^[a-z][a-z0-9_.-]{0,63}$" },
              passed: { const: true },
              subject: { type: "string", pattern: "^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$" },
            },
          },
        },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "diagnosis"],
      properties: {
        variant: { const: "unmet" },
        diagnosis: {
          type: "array",
          minItems: 1,
          maxItems: 32,
          items: { $ref: "urn:factory:human-desk:ObservationDiagnosis:1" },
        },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "resource"],
      properties: {
        variant: { const: "not_found" },
        resource: { type: "string", pattern: "^[a-z][a-z0-9_.:/-]{0,127}$" },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "cause"],
      properties: {
        variant: { const: "unavailable" },
        cause: {
          type: "string",
          enum: ["timeout", "upstream_error", "malformed_response", "access_denied", "unsafe_response", "unknown"],
        },
      },
    },
  ],
};
const pattern159 = new RegExp("^[a-z][a-z0-9_.-]{0,63}$", "u");
const pattern162 = new RegExp("^[a-z][a-z0-9_.:/-]{0,127}$", "u");
function validate88(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:human-desk:StepObservation:1" */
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
    const tag0 = data.variant;
    if (typeof tag0 == "string") {
      if (tag0 === "met") {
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
          if (data.checks === undefined) {
            const err1 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "checks" },
              message: "must have required property '" + "checks" + "'",
            };
            if (vErrors === null) {
              vErrors = [err1];
            } else {
              vErrors.push(err1);
            }
            errors++;
          }
          for (const key0 in data) {
            if (!(key0 === "variant" || key0 === "checks")) {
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
            if ("met" !== data.variant) {
              const err3 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/0/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "met" },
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
          if (data.checks !== undefined) {
            let data1 = data.checks;
            if (Array.isArray(data1)) {
              if (data1.length > 32) {
                const err4 = {
                  instancePath: instancePath + "/checks",
                  schemaPath: "#/oneOf/0/properties/checks/maxItems",
                  keyword: "maxItems",
                  params: { limit: 32 },
                  message: "must NOT have more than 32 items",
                };
                if (vErrors === null) {
                  vErrors = [err4];
                } else {
                  vErrors.push(err4);
                }
                errors++;
              }
              if (data1.length < 1) {
                const err5 = {
                  instancePath: instancePath + "/checks",
                  schemaPath: "#/oneOf/0/properties/checks/minItems",
                  keyword: "minItems",
                  params: { limit: 1 },
                  message: "must NOT have fewer than 1 items",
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
                  if (data2.name === undefined) {
                    const err6 = {
                      instancePath: instancePath + "/checks/" + i0,
                      schemaPath: "#/oneOf/0/properties/checks/items/required",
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
                  if (data2.passed === undefined) {
                    const err7 = {
                      instancePath: instancePath + "/checks/" + i0,
                      schemaPath: "#/oneOf/0/properties/checks/items/required",
                      keyword: "required",
                      params: { missingProperty: "passed" },
                      message: "must have required property '" + "passed" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err7];
                    } else {
                      vErrors.push(err7);
                    }
                    errors++;
                  }
                  for (const key1 in data2) {
                    if (!(key1 === "name" || key1 === "passed" || key1 === "subject")) {
                      const err8 = {
                        instancePath: instancePath + "/checks/" + i0,
                        schemaPath: "#/oneOf/0/properties/checks/items/additionalProperties",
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
                  if (data2.name !== undefined) {
                    let data3 = data2.name;
                    if (typeof data3 === "string") {
                      if (!pattern159.test(data3)) {
                        const err9 = {
                          instancePath: instancePath + "/checks/" + i0 + "/name",
                          schemaPath: "#/oneOf/0/properties/checks/items/properties/name/pattern",
                          keyword: "pattern",
                          params: { pattern: "^[a-z][a-z0-9_.-]{0,63}$" },
                          message: 'must match pattern "' + "^[a-z][a-z0-9_.-]{0,63}$" + '"',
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
                        instancePath: instancePath + "/checks/" + i0 + "/name",
                        schemaPath: "#/oneOf/0/properties/checks/items/properties/name/type",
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
                  if (data2.passed !== undefined) {
                    if (true !== data2.passed) {
                      const err11 = {
                        instancePath: instancePath + "/checks/" + i0 + "/passed",
                        schemaPath: "#/oneOf/0/properties/checks/items/properties/passed/const",
                        keyword: "const",
                        params: { allowedValue: true },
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
                  if (data2.subject !== undefined) {
                    let data5 = data2.subject;
                    if (typeof data5 === "string") {
                      if (!pattern20.test(data5)) {
                        const err12 = {
                          instancePath: instancePath + "/checks/" + i0 + "/subject",
                          schemaPath: "#/oneOf/0/properties/checks/items/properties/subject/pattern",
                          keyword: "pattern",
                          params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$" },
                          message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$" + '"',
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
                        instancePath: instancePath + "/checks/" + i0 + "/subject",
                        schemaPath: "#/oneOf/0/properties/checks/items/properties/subject/type",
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
                    instancePath: instancePath + "/checks/" + i0,
                    schemaPath: "#/oneOf/0/properties/checks/items/type",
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
              }
            } else {
              const err15 = {
                instancePath: instancePath + "/checks",
                schemaPath: "#/oneOf/0/properties/checks/type",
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
            schemaPath: "#/oneOf/0/type",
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
      } else if (tag0 === "unmet") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.variant === undefined) {
            const err17 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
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
          if (data.diagnosis === undefined) {
            const err18 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "diagnosis" },
              message: "must have required property '" + "diagnosis" + "'",
            };
            if (vErrors === null) {
              vErrors = [err18];
            } else {
              vErrors.push(err18);
            }
            errors++;
          }
          for (const key2 in data) {
            if (!(key2 === "variant" || key2 === "diagnosis")) {
              const err19 = {
                instancePath,
                schemaPath: "#/oneOf/1/additionalProperties",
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
          if (data.variant !== undefined) {
            if ("unmet" !== data.variant) {
              const err20 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/1/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "unmet" },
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
          if (data.diagnosis !== undefined) {
            let data7 = data.diagnosis;
            if (Array.isArray(data7)) {
              if (data7.length > 32) {
                const err21 = {
                  instancePath: instancePath + "/diagnosis",
                  schemaPath: "#/oneOf/1/properties/diagnosis/maxItems",
                  keyword: "maxItems",
                  params: { limit: 32 },
                  message: "must NOT have more than 32 items",
                };
                if (vErrors === null) {
                  vErrors = [err21];
                } else {
                  vErrors.push(err21);
                }
                errors++;
              }
              if (data7.length < 1) {
                const err22 = {
                  instancePath: instancePath + "/diagnosis",
                  schemaPath: "#/oneOf/1/properties/diagnosis/minItems",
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
              const len1 = data7.length;
              for (let i1 = 0; i1 < len1; i1++) {
                let data8 = data7[i1];
                if (data8 && typeof data8 == "object" && !Array.isArray(data8)) {
                  if (data8.code === undefined) {
                    const err23 = {
                      instancePath: instancePath + "/diagnosis/" + i1,
                      schemaPath: "urn:factory:human-desk:ObservationDiagnosis:1/required",
                      keyword: "required",
                      params: { missingProperty: "code" },
                      message: "must have required property '" + "code" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err23];
                    } else {
                      vErrors.push(err23);
                    }
                    errors++;
                  }
                  for (const key3 in data8) {
                    if (!(key3 === "code" || key3 === "target")) {
                      const err24 = {
                        instancePath: instancePath + "/diagnosis/" + i1,
                        schemaPath: "urn:factory:human-desk:ObservationDiagnosis:1/additionalProperties",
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
                  if (data8.code !== undefined) {
                    let data9 = data8.code;
                    if (typeof data9 !== "string") {
                      const err25 = {
                        instancePath: instancePath + "/diagnosis/" + i1 + "/code",
                        schemaPath: "urn:factory:human-desk:ObservationDiagnosis:1/properties/code/type",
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
                    if (
                      !(
                        data9 === "missing_binding" ||
                        data9 === "binding_unverified" ||
                        data9 === "binding_failing" ||
                        data9 === "credential_not_updated" ||
                        data9 === "previous_value_still_valid" ||
                        data9 === "invalid_private_key" ||
                        data9 === "app_credentials_invalid" ||
                        data9 === "installation_not_found" ||
                        data9 === "installation_suspended" ||
                        data9 === "missing_permission" ||
                        data9 === "excessive_permission" ||
                        data9 === "repository_not_accessible" ||
                        data9 === "poc_protection_not_enforced" ||
                        data9 === "oauth_token_rejected" ||
                        data9 === "organization_mismatch" ||
                        data9 === "team_not_accessible" ||
                        data9 === "health_check_failed"
                      )
                    ) {
                      const err26 = {
                        instancePath: instancePath + "/diagnosis/" + i1 + "/code",
                        schemaPath: "urn:factory:human-desk:ObservationDiagnosis:1/properties/code/enum",
                        keyword: "enum",
                        params: { allowedValues: schema49.properties.code.enum },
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
                  if (data8.target !== undefined) {
                    let data10 = data8.target;
                    if (typeof data10 === "string") {
                      if (!pattern20.test(data10)) {
                        const err27 = {
                          instancePath: instancePath + "/diagnosis/" + i1 + "/target",
                          schemaPath: "urn:factory:human-desk:ObservationDiagnosis:1/properties/target/pattern",
                          keyword: "pattern",
                          params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$" },
                          message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$" + '"',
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
                        instancePath: instancePath + "/diagnosis/" + i1 + "/target",
                        schemaPath: "urn:factory:human-desk:ObservationDiagnosis:1/properties/target/type",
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
                    instancePath: instancePath + "/diagnosis/" + i1,
                    schemaPath: "urn:factory:human-desk:ObservationDiagnosis:1/type",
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
                instancePath: instancePath + "/diagnosis",
                schemaPath: "#/oneOf/1/properties/diagnosis/type",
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
            instancePath,
            schemaPath: "#/oneOf/1/type",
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
      } else if (tag0 === "not_found") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.variant === undefined) {
            const err32 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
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
          if (data.resource === undefined) {
            const err33 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
              keyword: "required",
              params: { missingProperty: "resource" },
              message: "must have required property '" + "resource" + "'",
            };
            if (vErrors === null) {
              vErrors = [err33];
            } else {
              vErrors.push(err33);
            }
            errors++;
          }
          for (const key4 in data) {
            if (!(key4 === "variant" || key4 === "resource")) {
              const err34 = {
                instancePath,
                schemaPath: "#/oneOf/2/additionalProperties",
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
          if (data.variant !== undefined) {
            if ("not_found" !== data.variant) {
              const err35 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/2/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "not_found" },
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
          if (data.resource !== undefined) {
            let data12 = data.resource;
            if (typeof data12 === "string") {
              if (!pattern162.test(data12)) {
                const err36 = {
                  instancePath: instancePath + "/resource",
                  schemaPath: "#/oneOf/2/properties/resource/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[a-z][a-z0-9_.:/-]{0,127}$" },
                  message: 'must match pattern "' + "^[a-z][a-z0-9_.:/-]{0,127}$" + '"',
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
                instancePath: instancePath + "/resource",
                schemaPath: "#/oneOf/2/properties/resource/type",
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
            schemaPath: "#/oneOf/2/type",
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
      } else if (tag0 === "unavailable") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.variant === undefined) {
            const err39 = {
              instancePath,
              schemaPath: "#/oneOf/3/required",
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
          if (data.cause === undefined) {
            const err40 = {
              instancePath,
              schemaPath: "#/oneOf/3/required",
              keyword: "required",
              params: { missingProperty: "cause" },
              message: "must have required property '" + "cause" + "'",
            };
            if (vErrors === null) {
              vErrors = [err40];
            } else {
              vErrors.push(err40);
            }
            errors++;
          }
          for (const key5 in data) {
            if (!(key5 === "variant" || key5 === "cause")) {
              const err41 = {
                instancePath,
                schemaPath: "#/oneOf/3/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key5 },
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
            if ("unavailable" !== data.variant) {
              const err42 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/3/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "unavailable" },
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
          if (data.cause !== undefined) {
            let data14 = data.cause;
            if (typeof data14 !== "string") {
              const err43 = {
                instancePath: instancePath + "/cause",
                schemaPath: "#/oneOf/3/properties/cause/type",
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
            if (
              !(
                data14 === "timeout" ||
                data14 === "upstream_error" ||
                data14 === "malformed_response" ||
                data14 === "access_denied" ||
                data14 === "unsafe_response" ||
                data14 === "unknown"
              )
            ) {
              const err44 = {
                instancePath: instancePath + "/cause",
                schemaPath: "#/oneOf/3/properties/cause/enum",
                keyword: "enum",
                params: { allowedValues: schema188.oneOf[3].properties.cause.enum },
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
        } else {
          const err45 = {
            instancePath,
            schemaPath: "#/oneOf/3/type",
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
        if (props0 !== true) {
          props0 = true;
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
  validate88.errors = vErrors;
  evaluated0.props = props0;
  return errors === 0;
}
validate88.evaluated = { dynamicProps: true, dynamicItems: false };
export const validateStepObservationRef = validate31;
export const validateVerifiedHumanOutcome = validate30;
export const validateWithdrawWaiterResult = validate89;
const schema190 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:human-desk:WithdrawWaiterResult:1",
  title: "WithdrawWaiterResult",
  $comment: "lifecycle: draft. The owning feature sets the final fields before it moves to published.",
  description:
    "The withdrawn assignment ends as cancelled. With waiters remaining the step stays open. With no waiters, reserve the step for item cancellation under the lock so a new request opens another step. Only recordStep commits closure. Replay the original answer on retry.",
  type: "object",
  additionalProperties: false,
  required: ["variant"],
  properties: { variant: { type: "string", enum: ["waiters_remain", "no_waiters"] } },
};
function validate89(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:human-desk:WithdrawWaiterResult:1" */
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
    for (const key0 in data) {
      if (!(key0 === "variant")) {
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
    if (data.variant !== undefined) {
      let data0 = data.variant;
      if (typeof data0 !== "string") {
        const err2 = {
          instancePath: instancePath + "/variant",
          schemaPath: "#/properties/variant/type",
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
      if (!(data0 === "waiters_remain" || data0 === "no_waiters")) {
        const err3 = {
          instancePath: instancePath + "/variant",
          schemaPath: "#/properties/variant/enum",
          keyword: "enum",
          params: { allowedValues: schema190.properties.variant.enum },
          message: "must be equal to one of the allowed values",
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
  validate89.errors = vErrors;
  return errors === 0;
}
validate89.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
