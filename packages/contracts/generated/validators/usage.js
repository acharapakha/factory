import * as req0__ns from "ajv/dist/runtime/ucs2length.js";

const req0 = typeof req0__ns.default === "function" ? req0__ns : (req0__ns.default ?? req0__ns);

import * as req1__ns from "../../src/formats.ts";

const req1 = typeof req1__ns.default === "function" ? req1__ns : (req1__ns.default ?? req1__ns);

import * as req2__ns from "ajv/dist/runtime/equal.js";

const req2 = typeof req2__ns.default === "function" ? req2__ns : (req2__ns.default ?? req2__ns);
("use strict");
export const validateItemRunHistory = validate20;
const schema31 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:usage:ItemRunHistory:1",
  title: "ItemRunHistory",
  description:
    "Runs and conversation decisions across every start of the requested item’s ticket in time order, or just that item when unlinked.",
  type: "object",
  additionalProperties: false,
  required: ["projectId", "itemId", "priceListDate", "starts", "total", "runs"],
  properties: {
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    itemId: { $ref: "urn:factory:common:ItemId:1" },
    priceListDate: { type: "string", pattern: "^[0-9]{4}-[0-9]{2}-[0-9]{2}$" },
    starts: { type: "integer", minimum: 1, maximum: 9007199254740991 },
    total: { $ref: "urn:factory:usage:SpendSubtotal:1" },
    runs: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: [
          "runId",
          "tryNumber",
          "part",
          "purpose",
          "result",
          "program",
          "model",
          "startedAt",
          "endedAt",
          "state",
          "reason",
          "conversation",
          "newInputTokens",
          "cachedInputTokens",
          "outputTokens",
          "pricedUsd",
          "atMost",
          "countsComplete",
          "unpriced",
        ],
        properties: {
          runId: { $ref: "urn:factory:common:RunId:1" },
          tryNumber: { type: ["integer", "null"], minimum: 1, maximum: 9007199254740991 },
          purpose: { type: "string", minLength: 1, maxLength: 64 },
          result: { type: "string", minLength: 1, maxLength: 64 },
          part: { enum: ["wrote", "reviewed", "planned", "helped", null] },
          program: { type: ["string", "null"], pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
          model: {
            description: "The latest stored launch model. Each attempt is priced with its own model.",
            type: ["string", "null"],
          },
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
          state: { $ref: "urn:factory:common:Id:1" },
          reason: { type: ["string", "null"], pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
          conversation: { $ref: "urn:factory:usage:RunConversation:1" },
          newInputTokens: {
            description:
              "Reported fresh input including cache writes. Null when counts are missing and none were reported.",
            type: ["string", "null"],
            pattern: "^[0-9]+$",
          },
          cachedInputTokens: { type: ["string", "null"], pattern: "^[0-9]+$" },
          outputTokens: { type: ["string", "null"], pattern: "^[0-9]+$" },
          pricedUsd: {
            description: "List price of priced reports rounded to cents. Zero for a run with no model usage.",
            type: ["string", "null"],
            pattern: "^[0-9]+\\.[0-9]{2}$",
          },
          atMost: { type: "boolean" },
          countsComplete: {
            description: "Every attempt that could have called the model so far has usable counts.",
            type: "boolean",
          },
          unpriced: {
            description: "Counts are complete and at least one reported attempt has no list price.",
            type: "boolean",
          },
        },
      },
    },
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
  $id: "urn:factory:common:ItemId:1",
  title: "ItemId",
  description: "A work item (kernel ItemId).",
  type: "string",
  pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$",
  "x-factory-brand": "ItemId",
};
const schema34 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:usage:SpendSubtotal:1",
  title: "SpendSubtotal",
  description:
    "Sums over reports only. Pending attempts, missing attempts and older turns with gaps are separate counts outside reports. Unpriced attempts have reported tokens but no price.",
  type: "object",
  additionalProperties: false,
  required: [
    "tokens",
    "pricedUsd",
    "atMost",
    "reports",
    "unpricedAttempts",
    "receiptDatedReports",
    "pendingAttempts",
    "missingAttempts",
    "legacyTurnsWithoutReports",
  ],
  properties: {
    tokens: {
      description: "Total input and output as an integer string, or null without reports.",
      type: ["string", "null"],
      pattern: "^[0-9]+$",
    },
    pricedUsd: {
      description: "USD list price of priced reports rounded together to cents, or null without priced reports.",
      type: ["string", "null"],
      pattern: "^[0-9]+\\.[0-9]{2}$",
    },
    atMost: {
      description: 'Label the priced subtotal "at most" when a higher rate may have been used.',
      type: "boolean",
    },
    reports: { type: "integer", minimum: 0, maximum: 9007199254740991 },
    unpricedAttempts: { type: "integer", minimum: 0, maximum: 9007199254740991 },
    receiptDatedReports: { type: "integer", minimum: 0, maximum: 9007199254740991 },
    pendingAttempts: { type: "integer", minimum: 0, maximum: 9007199254740991 },
    missingAttempts: { type: "integer", minimum: 0, maximum: 9007199254740991 },
    legacyTurnsWithoutReports: { type: "integer", minimum: 0, maximum: 9007199254740991 },
  },
};
const schema35 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:RunId:1",
  title: "RunId",
  description: "One run of an assignment (kernel RunId).",
  type: "string",
  pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$",
  "x-factory-brand": "RunId",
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
  $id: "urn:factory:usage:RunConversation:1",
  title: "RunConversation",
  description:
    "How an opened conversation began. Started is a fresh start, resumed codes continue an existing conversation, and other codes give the reason for replacement. Null means no decision was recorded.",
  enum: [
    null,
    "started",
    "live_resumed",
    "resumed",
    "round_resumed",
    "quota",
    "too_long",
    "refused",
    "work_unread",
    "objective_changed",
    "permissions_changed",
    "account_changed",
    "tools_changed",
    "program_changed",
    "setup_changed",
    "binding_changed",
    "workspace_missing",
    "unsupported",
    "missing",
    "stalled",
  ],
};
const pattern4 = new RegExp("^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$", "u");
const pattern6 = new RegExp("^[0-9]{4}-[0-9]{2}-[0-9]{2}$", "u");
const pattern7 = new RegExp("^[0-9]+$", "u");
const pattern8 = new RegExp("^[0-9]+\\.[0-9]{2}$", "u");
const pattern11 = new RegExp("^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$", "u");
const func1 = Object.prototype.hasOwnProperty;
const func3 = req0.default;
const formats0 = req1["date-time"];
function validate20(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:usage:ItemRunHistory:1" */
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
    if (data.priceListDate === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "priceListDate" },
        message: "must have required property '" + "priceListDate" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.starts === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "starts" },
        message: "must have required property '" + "starts" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.total === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "total" },
        message: "must have required property '" + "total" + "'",
      };
      if (vErrors === null) {
        vErrors = [err4];
      } else {
        vErrors.push(err4);
      }
      errors++;
    }
    if (data.runs === undefined) {
      const err5 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "runs" },
        message: "must have required property '" + "runs" + "'",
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
          key0 === "priceListDate" ||
          key0 === "starts" ||
          key0 === "total" ||
          key0 === "runs"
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
    if (data.priceListDate !== undefined) {
      let data2 = data.priceListDate;
      if (typeof data2 === "string") {
        if (!pattern6.test(data2)) {
          const err11 = {
            instancePath: instancePath + "/priceListDate",
            schemaPath: "#/properties/priceListDate/pattern",
            keyword: "pattern",
            params: { pattern: "^[0-9]{4}-[0-9]{2}-[0-9]{2}$" },
            message: 'must match pattern "' + "^[0-9]{4}-[0-9]{2}-[0-9]{2}$" + '"',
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
          instancePath: instancePath + "/priceListDate",
          schemaPath: "#/properties/priceListDate/type",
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
    if (data.starts !== undefined) {
      let data3 = data.starts;
      if (!(typeof data3 == "number" && !(data3 % 1) && !isNaN(data3) && isFinite(data3))) {
        const err13 = {
          instancePath: instancePath + "/starts",
          schemaPath: "#/properties/starts/type",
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
            instancePath: instancePath + "/starts",
            schemaPath: "#/properties/starts/maximum",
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
        if (data3 < 1 || isNaN(data3)) {
          const err15 = {
            instancePath: instancePath + "/starts",
            schemaPath: "#/properties/starts/minimum",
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
    if (data.total !== undefined) {
      let data4 = data.total;
      if (data4 && typeof data4 == "object" && !Array.isArray(data4)) {
        if (data4.tokens === undefined) {
          const err16 = {
            instancePath: instancePath + "/total",
            schemaPath: "urn:factory:usage:SpendSubtotal:1/required",
            keyword: "required",
            params: { missingProperty: "tokens" },
            message: "must have required property '" + "tokens" + "'",
          };
          if (vErrors === null) {
            vErrors = [err16];
          } else {
            vErrors.push(err16);
          }
          errors++;
        }
        if (data4.pricedUsd === undefined) {
          const err17 = {
            instancePath: instancePath + "/total",
            schemaPath: "urn:factory:usage:SpendSubtotal:1/required",
            keyword: "required",
            params: { missingProperty: "pricedUsd" },
            message: "must have required property '" + "pricedUsd" + "'",
          };
          if (vErrors === null) {
            vErrors = [err17];
          } else {
            vErrors.push(err17);
          }
          errors++;
        }
        if (data4.atMost === undefined) {
          const err18 = {
            instancePath: instancePath + "/total",
            schemaPath: "urn:factory:usage:SpendSubtotal:1/required",
            keyword: "required",
            params: { missingProperty: "atMost" },
            message: "must have required property '" + "atMost" + "'",
          };
          if (vErrors === null) {
            vErrors = [err18];
          } else {
            vErrors.push(err18);
          }
          errors++;
        }
        if (data4.reports === undefined) {
          const err19 = {
            instancePath: instancePath + "/total",
            schemaPath: "urn:factory:usage:SpendSubtotal:1/required",
            keyword: "required",
            params: { missingProperty: "reports" },
            message: "must have required property '" + "reports" + "'",
          };
          if (vErrors === null) {
            vErrors = [err19];
          } else {
            vErrors.push(err19);
          }
          errors++;
        }
        if (data4.unpricedAttempts === undefined) {
          const err20 = {
            instancePath: instancePath + "/total",
            schemaPath: "urn:factory:usage:SpendSubtotal:1/required",
            keyword: "required",
            params: { missingProperty: "unpricedAttempts" },
            message: "must have required property '" + "unpricedAttempts" + "'",
          };
          if (vErrors === null) {
            vErrors = [err20];
          } else {
            vErrors.push(err20);
          }
          errors++;
        }
        if (data4.receiptDatedReports === undefined) {
          const err21 = {
            instancePath: instancePath + "/total",
            schemaPath: "urn:factory:usage:SpendSubtotal:1/required",
            keyword: "required",
            params: { missingProperty: "receiptDatedReports" },
            message: "must have required property '" + "receiptDatedReports" + "'",
          };
          if (vErrors === null) {
            vErrors = [err21];
          } else {
            vErrors.push(err21);
          }
          errors++;
        }
        if (data4.pendingAttempts === undefined) {
          const err22 = {
            instancePath: instancePath + "/total",
            schemaPath: "urn:factory:usage:SpendSubtotal:1/required",
            keyword: "required",
            params: { missingProperty: "pendingAttempts" },
            message: "must have required property '" + "pendingAttempts" + "'",
          };
          if (vErrors === null) {
            vErrors = [err22];
          } else {
            vErrors.push(err22);
          }
          errors++;
        }
        if (data4.missingAttempts === undefined) {
          const err23 = {
            instancePath: instancePath + "/total",
            schemaPath: "urn:factory:usage:SpendSubtotal:1/required",
            keyword: "required",
            params: { missingProperty: "missingAttempts" },
            message: "must have required property '" + "missingAttempts" + "'",
          };
          if (vErrors === null) {
            vErrors = [err23];
          } else {
            vErrors.push(err23);
          }
          errors++;
        }
        if (data4.legacyTurnsWithoutReports === undefined) {
          const err24 = {
            instancePath: instancePath + "/total",
            schemaPath: "urn:factory:usage:SpendSubtotal:1/required",
            keyword: "required",
            params: { missingProperty: "legacyTurnsWithoutReports" },
            message: "must have required property '" + "legacyTurnsWithoutReports" + "'",
          };
          if (vErrors === null) {
            vErrors = [err24];
          } else {
            vErrors.push(err24);
          }
          errors++;
        }
        for (const key1 in data4) {
          if (!func1.call(schema34.properties, key1)) {
            const err25 = {
              instancePath: instancePath + "/total",
              schemaPath: "urn:factory:usage:SpendSubtotal:1/additionalProperties",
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
        if (data4.tokens !== undefined) {
          let data5 = data4.tokens;
          if (typeof data5 !== "string" && data5 !== null) {
            const err26 = {
              instancePath: instancePath + "/total/tokens",
              schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/tokens/type",
              keyword: "type",
              params: { type: schema34.properties.tokens.type },
              message: "must be string,null",
            };
            if (vErrors === null) {
              vErrors = [err26];
            } else {
              vErrors.push(err26);
            }
            errors++;
          }
          if (typeof data5 === "string") {
            if (!pattern7.test(data5)) {
              const err27 = {
                instancePath: instancePath + "/total/tokens",
                schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/tokens/pattern",
                keyword: "pattern",
                params: { pattern: "^[0-9]+$" },
                message: 'must match pattern "' + "^[0-9]+$" + '"',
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
        if (data4.pricedUsd !== undefined) {
          let data6 = data4.pricedUsd;
          if (typeof data6 !== "string" && data6 !== null) {
            const err28 = {
              instancePath: instancePath + "/total/pricedUsd",
              schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/pricedUsd/type",
              keyword: "type",
              params: { type: schema34.properties.pricedUsd.type },
              message: "must be string,null",
            };
            if (vErrors === null) {
              vErrors = [err28];
            } else {
              vErrors.push(err28);
            }
            errors++;
          }
          if (typeof data6 === "string") {
            if (!pattern8.test(data6)) {
              const err29 = {
                instancePath: instancePath + "/total/pricedUsd",
                schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/pricedUsd/pattern",
                keyword: "pattern",
                params: { pattern: "^[0-9]+\\.[0-9]{2}$" },
                message: 'must match pattern "' + "^[0-9]+\\.[0-9]{2}$" + '"',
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
        if (data4.atMost !== undefined) {
          if (typeof data4.atMost !== "boolean") {
            const err30 = {
              instancePath: instancePath + "/total/atMost",
              schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/atMost/type",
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
        if (data4.reports !== undefined) {
          let data8 = data4.reports;
          if (!(typeof data8 == "number" && !(data8 % 1) && !isNaN(data8) && isFinite(data8))) {
            const err31 = {
              instancePath: instancePath + "/total/reports",
              schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/reports/type",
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
                instancePath: instancePath + "/total/reports",
                schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/reports/maximum",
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
            if (data8 < 0 || isNaN(data8)) {
              const err33 = {
                instancePath: instancePath + "/total/reports",
                schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/reports/minimum",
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
        if (data4.unpricedAttempts !== undefined) {
          let data9 = data4.unpricedAttempts;
          if (!(typeof data9 == "number" && !(data9 % 1) && !isNaN(data9) && isFinite(data9))) {
            const err34 = {
              instancePath: instancePath + "/total/unpricedAttempts",
              schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/unpricedAttempts/type",
              keyword: "type",
              params: { type: "integer" },
              message: "must be integer",
            };
            if (vErrors === null) {
              vErrors = [err34];
            } else {
              vErrors.push(err34);
            }
            errors++;
          }
          if (typeof data9 == "number" && isFinite(data9)) {
            if (data9 > 9007199254740991 || isNaN(data9)) {
              const err35 = {
                instancePath: instancePath + "/total/unpricedAttempts",
                schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/unpricedAttempts/maximum",
                keyword: "maximum",
                params: { comparison: "<=", limit: 9007199254740991 },
                message: "must be <= 9007199254740991",
              };
              if (vErrors === null) {
                vErrors = [err35];
              } else {
                vErrors.push(err35);
              }
              errors++;
            }
            if (data9 < 0 || isNaN(data9)) {
              const err36 = {
                instancePath: instancePath + "/total/unpricedAttempts",
                schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/unpricedAttempts/minimum",
                keyword: "minimum",
                params: { comparison: ">=", limit: 0 },
                message: "must be >= 0",
              };
              if (vErrors === null) {
                vErrors = [err36];
              } else {
                vErrors.push(err36);
              }
              errors++;
            }
          }
        }
        if (data4.receiptDatedReports !== undefined) {
          let data10 = data4.receiptDatedReports;
          if (!(typeof data10 == "number" && !(data10 % 1) && !isNaN(data10) && isFinite(data10))) {
            const err37 = {
              instancePath: instancePath + "/total/receiptDatedReports",
              schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/receiptDatedReports/type",
              keyword: "type",
              params: { type: "integer" },
              message: "must be integer",
            };
            if (vErrors === null) {
              vErrors = [err37];
            } else {
              vErrors.push(err37);
            }
            errors++;
          }
          if (typeof data10 == "number" && isFinite(data10)) {
            if (data10 > 9007199254740991 || isNaN(data10)) {
              const err38 = {
                instancePath: instancePath + "/total/receiptDatedReports",
                schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/receiptDatedReports/maximum",
                keyword: "maximum",
                params: { comparison: "<=", limit: 9007199254740991 },
                message: "must be <= 9007199254740991",
              };
              if (vErrors === null) {
                vErrors = [err38];
              } else {
                vErrors.push(err38);
              }
              errors++;
            }
            if (data10 < 0 || isNaN(data10)) {
              const err39 = {
                instancePath: instancePath + "/total/receiptDatedReports",
                schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/receiptDatedReports/minimum",
                keyword: "minimum",
                params: { comparison: ">=", limit: 0 },
                message: "must be >= 0",
              };
              if (vErrors === null) {
                vErrors = [err39];
              } else {
                vErrors.push(err39);
              }
              errors++;
            }
          }
        }
        if (data4.pendingAttempts !== undefined) {
          let data11 = data4.pendingAttempts;
          if (!(typeof data11 == "number" && !(data11 % 1) && !isNaN(data11) && isFinite(data11))) {
            const err40 = {
              instancePath: instancePath + "/total/pendingAttempts",
              schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/pendingAttempts/type",
              keyword: "type",
              params: { type: "integer" },
              message: "must be integer",
            };
            if (vErrors === null) {
              vErrors = [err40];
            } else {
              vErrors.push(err40);
            }
            errors++;
          }
          if (typeof data11 == "number" && isFinite(data11)) {
            if (data11 > 9007199254740991 || isNaN(data11)) {
              const err41 = {
                instancePath: instancePath + "/total/pendingAttempts",
                schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/pendingAttempts/maximum",
                keyword: "maximum",
                params: { comparison: "<=", limit: 9007199254740991 },
                message: "must be <= 9007199254740991",
              };
              if (vErrors === null) {
                vErrors = [err41];
              } else {
                vErrors.push(err41);
              }
              errors++;
            }
            if (data11 < 0 || isNaN(data11)) {
              const err42 = {
                instancePath: instancePath + "/total/pendingAttempts",
                schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/pendingAttempts/minimum",
                keyword: "minimum",
                params: { comparison: ">=", limit: 0 },
                message: "must be >= 0",
              };
              if (vErrors === null) {
                vErrors = [err42];
              } else {
                vErrors.push(err42);
              }
              errors++;
            }
          }
        }
        if (data4.missingAttempts !== undefined) {
          let data12 = data4.missingAttempts;
          if (!(typeof data12 == "number" && !(data12 % 1) && !isNaN(data12) && isFinite(data12))) {
            const err43 = {
              instancePath: instancePath + "/total/missingAttempts",
              schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/missingAttempts/type",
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
          if (typeof data12 == "number" && isFinite(data12)) {
            if (data12 > 9007199254740991 || isNaN(data12)) {
              const err44 = {
                instancePath: instancePath + "/total/missingAttempts",
                schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/missingAttempts/maximum",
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
            if (data12 < 0 || isNaN(data12)) {
              const err45 = {
                instancePath: instancePath + "/total/missingAttempts",
                schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/missingAttempts/minimum",
                keyword: "minimum",
                params: { comparison: ">=", limit: 0 },
                message: "must be >= 0",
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
        if (data4.legacyTurnsWithoutReports !== undefined) {
          let data13 = data4.legacyTurnsWithoutReports;
          if (!(typeof data13 == "number" && !(data13 % 1) && !isNaN(data13) && isFinite(data13))) {
            const err46 = {
              instancePath: instancePath + "/total/legacyTurnsWithoutReports",
              schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/legacyTurnsWithoutReports/type",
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
          if (typeof data13 == "number" && isFinite(data13)) {
            if (data13 > 9007199254740991 || isNaN(data13)) {
              const err47 = {
                instancePath: instancePath + "/total/legacyTurnsWithoutReports",
                schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/legacyTurnsWithoutReports/maximum",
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
            if (data13 < 0 || isNaN(data13)) {
              const err48 = {
                instancePath: instancePath + "/total/legacyTurnsWithoutReports",
                schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/legacyTurnsWithoutReports/minimum",
                keyword: "minimum",
                params: { comparison: ">=", limit: 0 },
                message: "must be >= 0",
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
      } else {
        const err49 = {
          instancePath: instancePath + "/total",
          schemaPath: "urn:factory:usage:SpendSubtotal:1/type",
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
    if (data.runs !== undefined) {
      let data14 = data.runs;
      if (Array.isArray(data14)) {
        const len0 = data14.length;
        for (let i0 = 0; i0 < len0; i0++) {
          let data15 = data14[i0];
          if (data15 && typeof data15 == "object" && !Array.isArray(data15)) {
            if (data15.runId === undefined) {
              const err50 = {
                instancePath: instancePath + "/runs/" + i0,
                schemaPath: "#/properties/runs/items/required",
                keyword: "required",
                params: { missingProperty: "runId" },
                message: "must have required property '" + "runId" + "'",
              };
              if (vErrors === null) {
                vErrors = [err50];
              } else {
                vErrors.push(err50);
              }
              errors++;
            }
            if (data15.tryNumber === undefined) {
              const err51 = {
                instancePath: instancePath + "/runs/" + i0,
                schemaPath: "#/properties/runs/items/required",
                keyword: "required",
                params: { missingProperty: "tryNumber" },
                message: "must have required property '" + "tryNumber" + "'",
              };
              if (vErrors === null) {
                vErrors = [err51];
              } else {
                vErrors.push(err51);
              }
              errors++;
            }
            if (data15.part === undefined) {
              const err52 = {
                instancePath: instancePath + "/runs/" + i0,
                schemaPath: "#/properties/runs/items/required",
                keyword: "required",
                params: { missingProperty: "part" },
                message: "must have required property '" + "part" + "'",
              };
              if (vErrors === null) {
                vErrors = [err52];
              } else {
                vErrors.push(err52);
              }
              errors++;
            }
            if (data15.purpose === undefined) {
              const err53 = {
                instancePath: instancePath + "/runs/" + i0,
                schemaPath: "#/properties/runs/items/required",
                keyword: "required",
                params: { missingProperty: "purpose" },
                message: "must have required property '" + "purpose" + "'",
              };
              if (vErrors === null) {
                vErrors = [err53];
              } else {
                vErrors.push(err53);
              }
              errors++;
            }
            if (data15.result === undefined) {
              const err54 = {
                instancePath: instancePath + "/runs/" + i0,
                schemaPath: "#/properties/runs/items/required",
                keyword: "required",
                params: { missingProperty: "result" },
                message: "must have required property '" + "result" + "'",
              };
              if (vErrors === null) {
                vErrors = [err54];
              } else {
                vErrors.push(err54);
              }
              errors++;
            }
            if (data15.program === undefined) {
              const err55 = {
                instancePath: instancePath + "/runs/" + i0,
                schemaPath: "#/properties/runs/items/required",
                keyword: "required",
                params: { missingProperty: "program" },
                message: "must have required property '" + "program" + "'",
              };
              if (vErrors === null) {
                vErrors = [err55];
              } else {
                vErrors.push(err55);
              }
              errors++;
            }
            if (data15.model === undefined) {
              const err56 = {
                instancePath: instancePath + "/runs/" + i0,
                schemaPath: "#/properties/runs/items/required",
                keyword: "required",
                params: { missingProperty: "model" },
                message: "must have required property '" + "model" + "'",
              };
              if (vErrors === null) {
                vErrors = [err56];
              } else {
                vErrors.push(err56);
              }
              errors++;
            }
            if (data15.startedAt === undefined) {
              const err57 = {
                instancePath: instancePath + "/runs/" + i0,
                schemaPath: "#/properties/runs/items/required",
                keyword: "required",
                params: { missingProperty: "startedAt" },
                message: "must have required property '" + "startedAt" + "'",
              };
              if (vErrors === null) {
                vErrors = [err57];
              } else {
                vErrors.push(err57);
              }
              errors++;
            }
            if (data15.endedAt === undefined) {
              const err58 = {
                instancePath: instancePath + "/runs/" + i0,
                schemaPath: "#/properties/runs/items/required",
                keyword: "required",
                params: { missingProperty: "endedAt" },
                message: "must have required property '" + "endedAt" + "'",
              };
              if (vErrors === null) {
                vErrors = [err58];
              } else {
                vErrors.push(err58);
              }
              errors++;
            }
            if (data15.state === undefined) {
              const err59 = {
                instancePath: instancePath + "/runs/" + i0,
                schemaPath: "#/properties/runs/items/required",
                keyword: "required",
                params: { missingProperty: "state" },
                message: "must have required property '" + "state" + "'",
              };
              if (vErrors === null) {
                vErrors = [err59];
              } else {
                vErrors.push(err59);
              }
              errors++;
            }
            if (data15.reason === undefined) {
              const err60 = {
                instancePath: instancePath + "/runs/" + i0,
                schemaPath: "#/properties/runs/items/required",
                keyword: "required",
                params: { missingProperty: "reason" },
                message: "must have required property '" + "reason" + "'",
              };
              if (vErrors === null) {
                vErrors = [err60];
              } else {
                vErrors.push(err60);
              }
              errors++;
            }
            if (data15.conversation === undefined) {
              const err61 = {
                instancePath: instancePath + "/runs/" + i0,
                schemaPath: "#/properties/runs/items/required",
                keyword: "required",
                params: { missingProperty: "conversation" },
                message: "must have required property '" + "conversation" + "'",
              };
              if (vErrors === null) {
                vErrors = [err61];
              } else {
                vErrors.push(err61);
              }
              errors++;
            }
            if (data15.newInputTokens === undefined) {
              const err62 = {
                instancePath: instancePath + "/runs/" + i0,
                schemaPath: "#/properties/runs/items/required",
                keyword: "required",
                params: { missingProperty: "newInputTokens" },
                message: "must have required property '" + "newInputTokens" + "'",
              };
              if (vErrors === null) {
                vErrors = [err62];
              } else {
                vErrors.push(err62);
              }
              errors++;
            }
            if (data15.cachedInputTokens === undefined) {
              const err63 = {
                instancePath: instancePath + "/runs/" + i0,
                schemaPath: "#/properties/runs/items/required",
                keyword: "required",
                params: { missingProperty: "cachedInputTokens" },
                message: "must have required property '" + "cachedInputTokens" + "'",
              };
              if (vErrors === null) {
                vErrors = [err63];
              } else {
                vErrors.push(err63);
              }
              errors++;
            }
            if (data15.outputTokens === undefined) {
              const err64 = {
                instancePath: instancePath + "/runs/" + i0,
                schemaPath: "#/properties/runs/items/required",
                keyword: "required",
                params: { missingProperty: "outputTokens" },
                message: "must have required property '" + "outputTokens" + "'",
              };
              if (vErrors === null) {
                vErrors = [err64];
              } else {
                vErrors.push(err64);
              }
              errors++;
            }
            if (data15.pricedUsd === undefined) {
              const err65 = {
                instancePath: instancePath + "/runs/" + i0,
                schemaPath: "#/properties/runs/items/required",
                keyword: "required",
                params: { missingProperty: "pricedUsd" },
                message: "must have required property '" + "pricedUsd" + "'",
              };
              if (vErrors === null) {
                vErrors = [err65];
              } else {
                vErrors.push(err65);
              }
              errors++;
            }
            if (data15.atMost === undefined) {
              const err66 = {
                instancePath: instancePath + "/runs/" + i0,
                schemaPath: "#/properties/runs/items/required",
                keyword: "required",
                params: { missingProperty: "atMost" },
                message: "must have required property '" + "atMost" + "'",
              };
              if (vErrors === null) {
                vErrors = [err66];
              } else {
                vErrors.push(err66);
              }
              errors++;
            }
            if (data15.countsComplete === undefined) {
              const err67 = {
                instancePath: instancePath + "/runs/" + i0,
                schemaPath: "#/properties/runs/items/required",
                keyword: "required",
                params: { missingProperty: "countsComplete" },
                message: "must have required property '" + "countsComplete" + "'",
              };
              if (vErrors === null) {
                vErrors = [err67];
              } else {
                vErrors.push(err67);
              }
              errors++;
            }
            if (data15.unpriced === undefined) {
              const err68 = {
                instancePath: instancePath + "/runs/" + i0,
                schemaPath: "#/properties/runs/items/required",
                keyword: "required",
                params: { missingProperty: "unpriced" },
                message: "must have required property '" + "unpriced" + "'",
              };
              if (vErrors === null) {
                vErrors = [err68];
              } else {
                vErrors.push(err68);
              }
              errors++;
            }
            for (const key2 in data15) {
              if (!func1.call(schema31.properties.runs.items.properties, key2)) {
                const err69 = {
                  instancePath: instancePath + "/runs/" + i0,
                  schemaPath: "#/properties/runs/items/additionalProperties",
                  keyword: "additionalProperties",
                  params: { additionalProperty: key2 },
                  message: "must NOT have additional properties",
                };
                if (vErrors === null) {
                  vErrors = [err69];
                } else {
                  vErrors.push(err69);
                }
                errors++;
              }
            }
            if (data15.runId !== undefined) {
              let data16 = data15.runId;
              if (typeof data16 === "string") {
                if (!pattern4.test(data16)) {
                  const err70 = {
                    instancePath: instancePath + "/runs/" + i0 + "/runId",
                    schemaPath: "urn:factory:common:RunId:1/pattern",
                    keyword: "pattern",
                    params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                    message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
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
                  instancePath: instancePath + "/runs/" + i0 + "/runId",
                  schemaPath: "urn:factory:common:RunId:1/type",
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
            if (data15.tryNumber !== undefined) {
              let data17 = data15.tryNumber;
              if (
                !(typeof data17 == "number" && !(data17 % 1) && !isNaN(data17) && isFinite(data17)) &&
                data17 !== null
              ) {
                const err72 = {
                  instancePath: instancePath + "/runs/" + i0 + "/tryNumber",
                  schemaPath: "#/properties/runs/items/properties/tryNumber/type",
                  keyword: "type",
                  params: { type: schema31.properties.runs.items.properties.tryNumber.type },
                  message: "must be integer,null",
                };
                if (vErrors === null) {
                  vErrors = [err72];
                } else {
                  vErrors.push(err72);
                }
                errors++;
              }
              if (typeof data17 == "number" && isFinite(data17)) {
                if (data17 > 9007199254740991 || isNaN(data17)) {
                  const err73 = {
                    instancePath: instancePath + "/runs/" + i0 + "/tryNumber",
                    schemaPath: "#/properties/runs/items/properties/tryNumber/maximum",
                    keyword: "maximum",
                    params: { comparison: "<=", limit: 9007199254740991 },
                    message: "must be <= 9007199254740991",
                  };
                  if (vErrors === null) {
                    vErrors = [err73];
                  } else {
                    vErrors.push(err73);
                  }
                  errors++;
                }
                if (data17 < 1 || isNaN(data17)) {
                  const err74 = {
                    instancePath: instancePath + "/runs/" + i0 + "/tryNumber",
                    schemaPath: "#/properties/runs/items/properties/tryNumber/minimum",
                    keyword: "minimum",
                    params: { comparison: ">=", limit: 1 },
                    message: "must be >= 1",
                  };
                  if (vErrors === null) {
                    vErrors = [err74];
                  } else {
                    vErrors.push(err74);
                  }
                  errors++;
                }
              }
            }
            if (data15.purpose !== undefined) {
              let data18 = data15.purpose;
              if (typeof data18 === "string") {
                if (func3(data18) > 64) {
                  const err75 = {
                    instancePath: instancePath + "/runs/" + i0 + "/purpose",
                    schemaPath: "#/properties/runs/items/properties/purpose/maxLength",
                    keyword: "maxLength",
                    params: { limit: 64 },
                    message: "must NOT have more than 64 characters",
                  };
                  if (vErrors === null) {
                    vErrors = [err75];
                  } else {
                    vErrors.push(err75);
                  }
                  errors++;
                }
                if (func3(data18) < 1) {
                  const err76 = {
                    instancePath: instancePath + "/runs/" + i0 + "/purpose",
                    schemaPath: "#/properties/runs/items/properties/purpose/minLength",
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
                  instancePath: instancePath + "/runs/" + i0 + "/purpose",
                  schemaPath: "#/properties/runs/items/properties/purpose/type",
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
            if (data15.result !== undefined) {
              let data19 = data15.result;
              if (typeof data19 === "string") {
                if (func3(data19) > 64) {
                  const err78 = {
                    instancePath: instancePath + "/runs/" + i0 + "/result",
                    schemaPath: "#/properties/runs/items/properties/result/maxLength",
                    keyword: "maxLength",
                    params: { limit: 64 },
                    message: "must NOT have more than 64 characters",
                  };
                  if (vErrors === null) {
                    vErrors = [err78];
                  } else {
                    vErrors.push(err78);
                  }
                  errors++;
                }
                if (func3(data19) < 1) {
                  const err79 = {
                    instancePath: instancePath + "/runs/" + i0 + "/result",
                    schemaPath: "#/properties/runs/items/properties/result/minLength",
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
                  instancePath: instancePath + "/runs/" + i0 + "/result",
                  schemaPath: "#/properties/runs/items/properties/result/type",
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
            if (data15.part !== undefined) {
              let data20 = data15.part;
              if (
                !(
                  data20 === "wrote" ||
                  data20 === "reviewed" ||
                  data20 === "planned" ||
                  data20 === "helped" ||
                  data20 === null
                )
              ) {
                const err81 = {
                  instancePath: instancePath + "/runs/" + i0 + "/part",
                  schemaPath: "#/properties/runs/items/properties/part/enum",
                  keyword: "enum",
                  params: { allowedValues: schema31.properties.runs.items.properties.part.enum },
                  message: "must be equal to one of the allowed values",
                };
                if (vErrors === null) {
                  vErrors = [err81];
                } else {
                  vErrors.push(err81);
                }
                errors++;
              }
            }
            if (data15.program !== undefined) {
              let data21 = data15.program;
              if (typeof data21 !== "string" && data21 !== null) {
                const err82 = {
                  instancePath: instancePath + "/runs/" + i0 + "/program",
                  schemaPath: "#/properties/runs/items/properties/program/type",
                  keyword: "type",
                  params: { type: schema31.properties.runs.items.properties.program.type },
                  message: "must be string,null",
                };
                if (vErrors === null) {
                  vErrors = [err82];
                } else {
                  vErrors.push(err82);
                }
                errors++;
              }
              if (typeof data21 === "string") {
                if (!pattern4.test(data21)) {
                  const err83 = {
                    instancePath: instancePath + "/runs/" + i0 + "/program",
                    schemaPath: "#/properties/runs/items/properties/program/pattern",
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
              }
            }
            if (data15.model !== undefined) {
              let data22 = data15.model;
              if (typeof data22 !== "string" && data22 !== null) {
                const err84 = {
                  instancePath: instancePath + "/runs/" + i0 + "/model",
                  schemaPath: "#/properties/runs/items/properties/model/type",
                  keyword: "type",
                  params: { type: schema31.properties.runs.items.properties.model.type },
                  message: "must be string,null",
                };
                if (vErrors === null) {
                  vErrors = [err84];
                } else {
                  vErrors.push(err84);
                }
                errors++;
              }
            }
            if (data15.startedAt !== undefined) {
              let data23 = data15.startedAt;
              if (typeof data23 !== "string" && data23 !== null) {
                const err85 = {
                  instancePath: instancePath + "/runs/" + i0 + "/startedAt",
                  schemaPath: "#/properties/runs/items/properties/startedAt/type",
                  keyword: "type",
                  params: { type: schema31.properties.runs.items.properties.startedAt.type },
                  message: "must be string,null",
                };
                if (vErrors === null) {
                  vErrors = [err85];
                } else {
                  vErrors.push(err85);
                }
                errors++;
              }
              if (typeof data23 === "string") {
                if (!pattern11.test(data23)) {
                  const err86 = {
                    instancePath: instancePath + "/runs/" + i0 + "/startedAt",
                    schemaPath: "#/properties/runs/items/properties/startedAt/pattern",
                    keyword: "pattern",
                    params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" },
                    message: 'must match pattern "' + "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" + '"',
                  };
                  if (vErrors === null) {
                    vErrors = [err86];
                  } else {
                    vErrors.push(err86);
                  }
                  errors++;
                }
                if (!formats0(data23)) {
                  const err87 = {
                    instancePath: instancePath + "/runs/" + i0 + "/startedAt",
                    schemaPath: "#/properties/runs/items/properties/startedAt/format",
                    keyword: "format",
                    params: { format: "date-time" },
                    message: 'must match format "' + "date-time" + '"',
                  };
                  if (vErrors === null) {
                    vErrors = [err87];
                  } else {
                    vErrors.push(err87);
                  }
                  errors++;
                }
              }
            }
            if (data15.endedAt !== undefined) {
              let data24 = data15.endedAt;
              if (typeof data24 !== "string" && data24 !== null) {
                const err88 = {
                  instancePath: instancePath + "/runs/" + i0 + "/endedAt",
                  schemaPath: "#/properties/runs/items/properties/endedAt/type",
                  keyword: "type",
                  params: { type: schema31.properties.runs.items.properties.endedAt.type },
                  message: "must be string,null",
                };
                if (vErrors === null) {
                  vErrors = [err88];
                } else {
                  vErrors.push(err88);
                }
                errors++;
              }
              if (typeof data24 === "string") {
                if (!pattern11.test(data24)) {
                  const err89 = {
                    instancePath: instancePath + "/runs/" + i0 + "/endedAt",
                    schemaPath: "#/properties/runs/items/properties/endedAt/pattern",
                    keyword: "pattern",
                    params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" },
                    message: 'must match pattern "' + "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" + '"',
                  };
                  if (vErrors === null) {
                    vErrors = [err89];
                  } else {
                    vErrors.push(err89);
                  }
                  errors++;
                }
                if (!formats0(data24)) {
                  const err90 = {
                    instancePath: instancePath + "/runs/" + i0 + "/endedAt",
                    schemaPath: "#/properties/runs/items/properties/endedAt/format",
                    keyword: "format",
                    params: { format: "date-time" },
                    message: 'must match format "' + "date-time" + '"',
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
            if (data15.state !== undefined) {
              let data25 = data15.state;
              if (typeof data25 === "string") {
                if (!pattern4.test(data25)) {
                  const err91 = {
                    instancePath: instancePath + "/runs/" + i0 + "/state",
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
                  instancePath: instancePath + "/runs/" + i0 + "/state",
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
            if (data15.reason !== undefined) {
              let data26 = data15.reason;
              if (typeof data26 !== "string" && data26 !== null) {
                const err93 = {
                  instancePath: instancePath + "/runs/" + i0 + "/reason",
                  schemaPath: "#/properties/runs/items/properties/reason/type",
                  keyword: "type",
                  params: { type: schema31.properties.runs.items.properties.reason.type },
                  message: "must be string,null",
                };
                if (vErrors === null) {
                  vErrors = [err93];
                } else {
                  vErrors.push(err93);
                }
                errors++;
              }
              if (typeof data26 === "string") {
                if (!pattern4.test(data26)) {
                  const err94 = {
                    instancePath: instancePath + "/runs/" + i0 + "/reason",
                    schemaPath: "#/properties/runs/items/properties/reason/pattern",
                    keyword: "pattern",
                    params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                    message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                  };
                  if (vErrors === null) {
                    vErrors = [err94];
                  } else {
                    vErrors.push(err94);
                  }
                  errors++;
                }
              }
            }
            if (data15.conversation !== undefined) {
              let data27 = data15.conversation;
              if (
                !(
                  data27 === null ||
                  data27 === "started" ||
                  data27 === "live_resumed" ||
                  data27 === "resumed" ||
                  data27 === "round_resumed" ||
                  data27 === "quota" ||
                  data27 === "too_long" ||
                  data27 === "refused" ||
                  data27 === "work_unread" ||
                  data27 === "objective_changed" ||
                  data27 === "permissions_changed" ||
                  data27 === "account_changed" ||
                  data27 === "tools_changed" ||
                  data27 === "program_changed" ||
                  data27 === "setup_changed" ||
                  data27 === "binding_changed" ||
                  data27 === "workspace_missing" ||
                  data27 === "unsupported" ||
                  data27 === "missing" ||
                  data27 === "stalled"
                )
              ) {
                const err95 = {
                  instancePath: instancePath + "/runs/" + i0 + "/conversation",
                  schemaPath: "urn:factory:usage:RunConversation:1/enum",
                  keyword: "enum",
                  params: { allowedValues: schema37.enum },
                  message: "must be equal to one of the allowed values",
                };
                if (vErrors === null) {
                  vErrors = [err95];
                } else {
                  vErrors.push(err95);
                }
                errors++;
              }
            }
            if (data15.newInputTokens !== undefined) {
              let data28 = data15.newInputTokens;
              if (typeof data28 !== "string" && data28 !== null) {
                const err96 = {
                  instancePath: instancePath + "/runs/" + i0 + "/newInputTokens",
                  schemaPath: "#/properties/runs/items/properties/newInputTokens/type",
                  keyword: "type",
                  params: { type: schema31.properties.runs.items.properties.newInputTokens.type },
                  message: "must be string,null",
                };
                if (vErrors === null) {
                  vErrors = [err96];
                } else {
                  vErrors.push(err96);
                }
                errors++;
              }
              if (typeof data28 === "string") {
                if (!pattern7.test(data28)) {
                  const err97 = {
                    instancePath: instancePath + "/runs/" + i0 + "/newInputTokens",
                    schemaPath: "#/properties/runs/items/properties/newInputTokens/pattern",
                    keyword: "pattern",
                    params: { pattern: "^[0-9]+$" },
                    message: 'must match pattern "' + "^[0-9]+$" + '"',
                  };
                  if (vErrors === null) {
                    vErrors = [err97];
                  } else {
                    vErrors.push(err97);
                  }
                  errors++;
                }
              }
            }
            if (data15.cachedInputTokens !== undefined) {
              let data29 = data15.cachedInputTokens;
              if (typeof data29 !== "string" && data29 !== null) {
                const err98 = {
                  instancePath: instancePath + "/runs/" + i0 + "/cachedInputTokens",
                  schemaPath: "#/properties/runs/items/properties/cachedInputTokens/type",
                  keyword: "type",
                  params: { type: schema31.properties.runs.items.properties.cachedInputTokens.type },
                  message: "must be string,null",
                };
                if (vErrors === null) {
                  vErrors = [err98];
                } else {
                  vErrors.push(err98);
                }
                errors++;
              }
              if (typeof data29 === "string") {
                if (!pattern7.test(data29)) {
                  const err99 = {
                    instancePath: instancePath + "/runs/" + i0 + "/cachedInputTokens",
                    schemaPath: "#/properties/runs/items/properties/cachedInputTokens/pattern",
                    keyword: "pattern",
                    params: { pattern: "^[0-9]+$" },
                    message: 'must match pattern "' + "^[0-9]+$" + '"',
                  };
                  if (vErrors === null) {
                    vErrors = [err99];
                  } else {
                    vErrors.push(err99);
                  }
                  errors++;
                }
              }
            }
            if (data15.outputTokens !== undefined) {
              let data30 = data15.outputTokens;
              if (typeof data30 !== "string" && data30 !== null) {
                const err100 = {
                  instancePath: instancePath + "/runs/" + i0 + "/outputTokens",
                  schemaPath: "#/properties/runs/items/properties/outputTokens/type",
                  keyword: "type",
                  params: { type: schema31.properties.runs.items.properties.outputTokens.type },
                  message: "must be string,null",
                };
                if (vErrors === null) {
                  vErrors = [err100];
                } else {
                  vErrors.push(err100);
                }
                errors++;
              }
              if (typeof data30 === "string") {
                if (!pattern7.test(data30)) {
                  const err101 = {
                    instancePath: instancePath + "/runs/" + i0 + "/outputTokens",
                    schemaPath: "#/properties/runs/items/properties/outputTokens/pattern",
                    keyword: "pattern",
                    params: { pattern: "^[0-9]+$" },
                    message: 'must match pattern "' + "^[0-9]+$" + '"',
                  };
                  if (vErrors === null) {
                    vErrors = [err101];
                  } else {
                    vErrors.push(err101);
                  }
                  errors++;
                }
              }
            }
            if (data15.pricedUsd !== undefined) {
              let data31 = data15.pricedUsd;
              if (typeof data31 !== "string" && data31 !== null) {
                const err102 = {
                  instancePath: instancePath + "/runs/" + i0 + "/pricedUsd",
                  schemaPath: "#/properties/runs/items/properties/pricedUsd/type",
                  keyword: "type",
                  params: { type: schema31.properties.runs.items.properties.pricedUsd.type },
                  message: "must be string,null",
                };
                if (vErrors === null) {
                  vErrors = [err102];
                } else {
                  vErrors.push(err102);
                }
                errors++;
              }
              if (typeof data31 === "string") {
                if (!pattern8.test(data31)) {
                  const err103 = {
                    instancePath: instancePath + "/runs/" + i0 + "/pricedUsd",
                    schemaPath: "#/properties/runs/items/properties/pricedUsd/pattern",
                    keyword: "pattern",
                    params: { pattern: "^[0-9]+\\.[0-9]{2}$" },
                    message: 'must match pattern "' + "^[0-9]+\\.[0-9]{2}$" + '"',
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
            if (data15.atMost !== undefined) {
              if (typeof data15.atMost !== "boolean") {
                const err104 = {
                  instancePath: instancePath + "/runs/" + i0 + "/atMost",
                  schemaPath: "#/properties/runs/items/properties/atMost/type",
                  keyword: "type",
                  params: { type: "boolean" },
                  message: "must be boolean",
                };
                if (vErrors === null) {
                  vErrors = [err104];
                } else {
                  vErrors.push(err104);
                }
                errors++;
              }
            }
            if (data15.countsComplete !== undefined) {
              if (typeof data15.countsComplete !== "boolean") {
                const err105 = {
                  instancePath: instancePath + "/runs/" + i0 + "/countsComplete",
                  schemaPath: "#/properties/runs/items/properties/countsComplete/type",
                  keyword: "type",
                  params: { type: "boolean" },
                  message: "must be boolean",
                };
                if (vErrors === null) {
                  vErrors = [err105];
                } else {
                  vErrors.push(err105);
                }
                errors++;
              }
            }
            if (data15.unpriced !== undefined) {
              if (typeof data15.unpriced !== "boolean") {
                const err106 = {
                  instancePath: instancePath + "/runs/" + i0 + "/unpriced",
                  schemaPath: "#/properties/runs/items/properties/unpriced/type",
                  keyword: "type",
                  params: { type: "boolean" },
                  message: "must be boolean",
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
              instancePath: instancePath + "/runs/" + i0,
              schemaPath: "#/properties/runs/items/type",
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
          instancePath: instancePath + "/runs",
          schemaPath: "#/properties/runs/type",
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
  } else {
    const err109 = {
      instancePath,
      schemaPath: "#/type",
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
  validate20.errors = vErrors;
  return errors === 0;
}
validate20.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateItemRunSpend = validate21;
const schema38 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:usage:ItemRunSpend:1",
  title: "ItemRunSpend",
  description: "Runs across every start of the requested item’s ticket in time order, or just that item when unlinked.",
  type: "object",
  additionalProperties: false,
  required: ["projectId", "itemId", "priceListDate", "starts", "total", "runs"],
  properties: {
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    itemId: { $ref: "urn:factory:common:ItemId:1" },
    priceListDate: { type: "string", pattern: "^[0-9]{4}-[0-9]{2}-[0-9]{2}$" },
    starts: { type: "integer", minimum: 1, maximum: 9007199254740991 },
    total: { $ref: "urn:factory:usage:SpendSubtotal:1" },
    runs: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: [
          "runId",
          "tryNumber",
          "part",
          "purpose",
          "result",
          "program",
          "model",
          "startedAt",
          "endedAt",
          "state",
          "reason",
          "newInputTokens",
          "cachedInputTokens",
          "outputTokens",
          "pricedUsd",
          "atMost",
          "countsComplete",
          "unpriced",
        ],
        properties: {
          runId: { $ref: "urn:factory:common:RunId:1" },
          tryNumber: { type: ["integer", "null"], minimum: 1, maximum: 9007199254740991 },
          purpose: { type: "string", minLength: 1, maxLength: 64 },
          result: { type: "string", minLength: 1, maxLength: 64 },
          part: { enum: ["wrote", "reviewed", "planned", "helped", null] },
          program: { type: ["string", "null"], pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
          model: {
            description: "The latest stored launch model. Each attempt is priced with its own model.",
            type: ["string", "null"],
          },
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
          state: { $ref: "urn:factory:common:Id:1" },
          reason: { type: ["string", "null"], pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
          newInputTokens: {
            description:
              "Reported fresh input including cache writes. Null when counts are missing and none were reported.",
            type: ["string", "null"],
            pattern: "^[0-9]+$",
          },
          cachedInputTokens: { type: ["string", "null"], pattern: "^[0-9]+$" },
          outputTokens: { type: ["string", "null"], pattern: "^[0-9]+$" },
          pricedUsd: {
            description: "List price of priced reports rounded to cents. Zero for a run with no model usage.",
            type: ["string", "null"],
            pattern: "^[0-9]+\\.[0-9]{2}$",
          },
          atMost: { type: "boolean" },
          countsComplete: {
            description: "Every attempt that could have called the model so far has usable counts.",
            type: "boolean",
          },
          unpriced: {
            description: "Counts are complete and at least one reported attempt has no list price.",
            type: "boolean",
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
  /*# sourceURL="urn:factory:usage:ItemRunSpend:1" */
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
    if (data.priceListDate === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "priceListDate" },
        message: "must have required property '" + "priceListDate" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.starts === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "starts" },
        message: "must have required property '" + "starts" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.total === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "total" },
        message: "must have required property '" + "total" + "'",
      };
      if (vErrors === null) {
        vErrors = [err4];
      } else {
        vErrors.push(err4);
      }
      errors++;
    }
    if (data.runs === undefined) {
      const err5 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "runs" },
        message: "must have required property '" + "runs" + "'",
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
          key0 === "priceListDate" ||
          key0 === "starts" ||
          key0 === "total" ||
          key0 === "runs"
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
    if (data.priceListDate !== undefined) {
      let data2 = data.priceListDate;
      if (typeof data2 === "string") {
        if (!pattern6.test(data2)) {
          const err11 = {
            instancePath: instancePath + "/priceListDate",
            schemaPath: "#/properties/priceListDate/pattern",
            keyword: "pattern",
            params: { pattern: "^[0-9]{4}-[0-9]{2}-[0-9]{2}$" },
            message: 'must match pattern "' + "^[0-9]{4}-[0-9]{2}-[0-9]{2}$" + '"',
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
          instancePath: instancePath + "/priceListDate",
          schemaPath: "#/properties/priceListDate/type",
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
    if (data.starts !== undefined) {
      let data3 = data.starts;
      if (!(typeof data3 == "number" && !(data3 % 1) && !isNaN(data3) && isFinite(data3))) {
        const err13 = {
          instancePath: instancePath + "/starts",
          schemaPath: "#/properties/starts/type",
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
            instancePath: instancePath + "/starts",
            schemaPath: "#/properties/starts/maximum",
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
        if (data3 < 1 || isNaN(data3)) {
          const err15 = {
            instancePath: instancePath + "/starts",
            schemaPath: "#/properties/starts/minimum",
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
    if (data.total !== undefined) {
      let data4 = data.total;
      if (data4 && typeof data4 == "object" && !Array.isArray(data4)) {
        if (data4.tokens === undefined) {
          const err16 = {
            instancePath: instancePath + "/total",
            schemaPath: "urn:factory:usage:SpendSubtotal:1/required",
            keyword: "required",
            params: { missingProperty: "tokens" },
            message: "must have required property '" + "tokens" + "'",
          };
          if (vErrors === null) {
            vErrors = [err16];
          } else {
            vErrors.push(err16);
          }
          errors++;
        }
        if (data4.pricedUsd === undefined) {
          const err17 = {
            instancePath: instancePath + "/total",
            schemaPath: "urn:factory:usage:SpendSubtotal:1/required",
            keyword: "required",
            params: { missingProperty: "pricedUsd" },
            message: "must have required property '" + "pricedUsd" + "'",
          };
          if (vErrors === null) {
            vErrors = [err17];
          } else {
            vErrors.push(err17);
          }
          errors++;
        }
        if (data4.atMost === undefined) {
          const err18 = {
            instancePath: instancePath + "/total",
            schemaPath: "urn:factory:usage:SpendSubtotal:1/required",
            keyword: "required",
            params: { missingProperty: "atMost" },
            message: "must have required property '" + "atMost" + "'",
          };
          if (vErrors === null) {
            vErrors = [err18];
          } else {
            vErrors.push(err18);
          }
          errors++;
        }
        if (data4.reports === undefined) {
          const err19 = {
            instancePath: instancePath + "/total",
            schemaPath: "urn:factory:usage:SpendSubtotal:1/required",
            keyword: "required",
            params: { missingProperty: "reports" },
            message: "must have required property '" + "reports" + "'",
          };
          if (vErrors === null) {
            vErrors = [err19];
          } else {
            vErrors.push(err19);
          }
          errors++;
        }
        if (data4.unpricedAttempts === undefined) {
          const err20 = {
            instancePath: instancePath + "/total",
            schemaPath: "urn:factory:usage:SpendSubtotal:1/required",
            keyword: "required",
            params: { missingProperty: "unpricedAttempts" },
            message: "must have required property '" + "unpricedAttempts" + "'",
          };
          if (vErrors === null) {
            vErrors = [err20];
          } else {
            vErrors.push(err20);
          }
          errors++;
        }
        if (data4.receiptDatedReports === undefined) {
          const err21 = {
            instancePath: instancePath + "/total",
            schemaPath: "urn:factory:usage:SpendSubtotal:1/required",
            keyword: "required",
            params: { missingProperty: "receiptDatedReports" },
            message: "must have required property '" + "receiptDatedReports" + "'",
          };
          if (vErrors === null) {
            vErrors = [err21];
          } else {
            vErrors.push(err21);
          }
          errors++;
        }
        if (data4.pendingAttempts === undefined) {
          const err22 = {
            instancePath: instancePath + "/total",
            schemaPath: "urn:factory:usage:SpendSubtotal:1/required",
            keyword: "required",
            params: { missingProperty: "pendingAttempts" },
            message: "must have required property '" + "pendingAttempts" + "'",
          };
          if (vErrors === null) {
            vErrors = [err22];
          } else {
            vErrors.push(err22);
          }
          errors++;
        }
        if (data4.missingAttempts === undefined) {
          const err23 = {
            instancePath: instancePath + "/total",
            schemaPath: "urn:factory:usage:SpendSubtotal:1/required",
            keyword: "required",
            params: { missingProperty: "missingAttempts" },
            message: "must have required property '" + "missingAttempts" + "'",
          };
          if (vErrors === null) {
            vErrors = [err23];
          } else {
            vErrors.push(err23);
          }
          errors++;
        }
        if (data4.legacyTurnsWithoutReports === undefined) {
          const err24 = {
            instancePath: instancePath + "/total",
            schemaPath: "urn:factory:usage:SpendSubtotal:1/required",
            keyword: "required",
            params: { missingProperty: "legacyTurnsWithoutReports" },
            message: "must have required property '" + "legacyTurnsWithoutReports" + "'",
          };
          if (vErrors === null) {
            vErrors = [err24];
          } else {
            vErrors.push(err24);
          }
          errors++;
        }
        for (const key1 in data4) {
          if (!func1.call(schema34.properties, key1)) {
            const err25 = {
              instancePath: instancePath + "/total",
              schemaPath: "urn:factory:usage:SpendSubtotal:1/additionalProperties",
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
        if (data4.tokens !== undefined) {
          let data5 = data4.tokens;
          if (typeof data5 !== "string" && data5 !== null) {
            const err26 = {
              instancePath: instancePath + "/total/tokens",
              schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/tokens/type",
              keyword: "type",
              params: { type: schema34.properties.tokens.type },
              message: "must be string,null",
            };
            if (vErrors === null) {
              vErrors = [err26];
            } else {
              vErrors.push(err26);
            }
            errors++;
          }
          if (typeof data5 === "string") {
            if (!pattern7.test(data5)) {
              const err27 = {
                instancePath: instancePath + "/total/tokens",
                schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/tokens/pattern",
                keyword: "pattern",
                params: { pattern: "^[0-9]+$" },
                message: 'must match pattern "' + "^[0-9]+$" + '"',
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
        if (data4.pricedUsd !== undefined) {
          let data6 = data4.pricedUsd;
          if (typeof data6 !== "string" && data6 !== null) {
            const err28 = {
              instancePath: instancePath + "/total/pricedUsd",
              schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/pricedUsd/type",
              keyword: "type",
              params: { type: schema34.properties.pricedUsd.type },
              message: "must be string,null",
            };
            if (vErrors === null) {
              vErrors = [err28];
            } else {
              vErrors.push(err28);
            }
            errors++;
          }
          if (typeof data6 === "string") {
            if (!pattern8.test(data6)) {
              const err29 = {
                instancePath: instancePath + "/total/pricedUsd",
                schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/pricedUsd/pattern",
                keyword: "pattern",
                params: { pattern: "^[0-9]+\\.[0-9]{2}$" },
                message: 'must match pattern "' + "^[0-9]+\\.[0-9]{2}$" + '"',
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
        if (data4.atMost !== undefined) {
          if (typeof data4.atMost !== "boolean") {
            const err30 = {
              instancePath: instancePath + "/total/atMost",
              schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/atMost/type",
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
        if (data4.reports !== undefined) {
          let data8 = data4.reports;
          if (!(typeof data8 == "number" && !(data8 % 1) && !isNaN(data8) && isFinite(data8))) {
            const err31 = {
              instancePath: instancePath + "/total/reports",
              schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/reports/type",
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
                instancePath: instancePath + "/total/reports",
                schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/reports/maximum",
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
            if (data8 < 0 || isNaN(data8)) {
              const err33 = {
                instancePath: instancePath + "/total/reports",
                schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/reports/minimum",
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
        if (data4.unpricedAttempts !== undefined) {
          let data9 = data4.unpricedAttempts;
          if (!(typeof data9 == "number" && !(data9 % 1) && !isNaN(data9) && isFinite(data9))) {
            const err34 = {
              instancePath: instancePath + "/total/unpricedAttempts",
              schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/unpricedAttempts/type",
              keyword: "type",
              params: { type: "integer" },
              message: "must be integer",
            };
            if (vErrors === null) {
              vErrors = [err34];
            } else {
              vErrors.push(err34);
            }
            errors++;
          }
          if (typeof data9 == "number" && isFinite(data9)) {
            if (data9 > 9007199254740991 || isNaN(data9)) {
              const err35 = {
                instancePath: instancePath + "/total/unpricedAttempts",
                schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/unpricedAttempts/maximum",
                keyword: "maximum",
                params: { comparison: "<=", limit: 9007199254740991 },
                message: "must be <= 9007199254740991",
              };
              if (vErrors === null) {
                vErrors = [err35];
              } else {
                vErrors.push(err35);
              }
              errors++;
            }
            if (data9 < 0 || isNaN(data9)) {
              const err36 = {
                instancePath: instancePath + "/total/unpricedAttempts",
                schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/unpricedAttempts/minimum",
                keyword: "minimum",
                params: { comparison: ">=", limit: 0 },
                message: "must be >= 0",
              };
              if (vErrors === null) {
                vErrors = [err36];
              } else {
                vErrors.push(err36);
              }
              errors++;
            }
          }
        }
        if (data4.receiptDatedReports !== undefined) {
          let data10 = data4.receiptDatedReports;
          if (!(typeof data10 == "number" && !(data10 % 1) && !isNaN(data10) && isFinite(data10))) {
            const err37 = {
              instancePath: instancePath + "/total/receiptDatedReports",
              schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/receiptDatedReports/type",
              keyword: "type",
              params: { type: "integer" },
              message: "must be integer",
            };
            if (vErrors === null) {
              vErrors = [err37];
            } else {
              vErrors.push(err37);
            }
            errors++;
          }
          if (typeof data10 == "number" && isFinite(data10)) {
            if (data10 > 9007199254740991 || isNaN(data10)) {
              const err38 = {
                instancePath: instancePath + "/total/receiptDatedReports",
                schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/receiptDatedReports/maximum",
                keyword: "maximum",
                params: { comparison: "<=", limit: 9007199254740991 },
                message: "must be <= 9007199254740991",
              };
              if (vErrors === null) {
                vErrors = [err38];
              } else {
                vErrors.push(err38);
              }
              errors++;
            }
            if (data10 < 0 || isNaN(data10)) {
              const err39 = {
                instancePath: instancePath + "/total/receiptDatedReports",
                schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/receiptDatedReports/minimum",
                keyword: "minimum",
                params: { comparison: ">=", limit: 0 },
                message: "must be >= 0",
              };
              if (vErrors === null) {
                vErrors = [err39];
              } else {
                vErrors.push(err39);
              }
              errors++;
            }
          }
        }
        if (data4.pendingAttempts !== undefined) {
          let data11 = data4.pendingAttempts;
          if (!(typeof data11 == "number" && !(data11 % 1) && !isNaN(data11) && isFinite(data11))) {
            const err40 = {
              instancePath: instancePath + "/total/pendingAttempts",
              schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/pendingAttempts/type",
              keyword: "type",
              params: { type: "integer" },
              message: "must be integer",
            };
            if (vErrors === null) {
              vErrors = [err40];
            } else {
              vErrors.push(err40);
            }
            errors++;
          }
          if (typeof data11 == "number" && isFinite(data11)) {
            if (data11 > 9007199254740991 || isNaN(data11)) {
              const err41 = {
                instancePath: instancePath + "/total/pendingAttempts",
                schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/pendingAttempts/maximum",
                keyword: "maximum",
                params: { comparison: "<=", limit: 9007199254740991 },
                message: "must be <= 9007199254740991",
              };
              if (vErrors === null) {
                vErrors = [err41];
              } else {
                vErrors.push(err41);
              }
              errors++;
            }
            if (data11 < 0 || isNaN(data11)) {
              const err42 = {
                instancePath: instancePath + "/total/pendingAttempts",
                schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/pendingAttempts/minimum",
                keyword: "minimum",
                params: { comparison: ">=", limit: 0 },
                message: "must be >= 0",
              };
              if (vErrors === null) {
                vErrors = [err42];
              } else {
                vErrors.push(err42);
              }
              errors++;
            }
          }
        }
        if (data4.missingAttempts !== undefined) {
          let data12 = data4.missingAttempts;
          if (!(typeof data12 == "number" && !(data12 % 1) && !isNaN(data12) && isFinite(data12))) {
            const err43 = {
              instancePath: instancePath + "/total/missingAttempts",
              schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/missingAttempts/type",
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
          if (typeof data12 == "number" && isFinite(data12)) {
            if (data12 > 9007199254740991 || isNaN(data12)) {
              const err44 = {
                instancePath: instancePath + "/total/missingAttempts",
                schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/missingAttempts/maximum",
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
            if (data12 < 0 || isNaN(data12)) {
              const err45 = {
                instancePath: instancePath + "/total/missingAttempts",
                schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/missingAttempts/minimum",
                keyword: "minimum",
                params: { comparison: ">=", limit: 0 },
                message: "must be >= 0",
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
        if (data4.legacyTurnsWithoutReports !== undefined) {
          let data13 = data4.legacyTurnsWithoutReports;
          if (!(typeof data13 == "number" && !(data13 % 1) && !isNaN(data13) && isFinite(data13))) {
            const err46 = {
              instancePath: instancePath + "/total/legacyTurnsWithoutReports",
              schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/legacyTurnsWithoutReports/type",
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
          if (typeof data13 == "number" && isFinite(data13)) {
            if (data13 > 9007199254740991 || isNaN(data13)) {
              const err47 = {
                instancePath: instancePath + "/total/legacyTurnsWithoutReports",
                schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/legacyTurnsWithoutReports/maximum",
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
            if (data13 < 0 || isNaN(data13)) {
              const err48 = {
                instancePath: instancePath + "/total/legacyTurnsWithoutReports",
                schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/legacyTurnsWithoutReports/minimum",
                keyword: "minimum",
                params: { comparison: ">=", limit: 0 },
                message: "must be >= 0",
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
      } else {
        const err49 = {
          instancePath: instancePath + "/total",
          schemaPath: "urn:factory:usage:SpendSubtotal:1/type",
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
    if (data.runs !== undefined) {
      let data14 = data.runs;
      if (Array.isArray(data14)) {
        const len0 = data14.length;
        for (let i0 = 0; i0 < len0; i0++) {
          let data15 = data14[i0];
          if (data15 && typeof data15 == "object" && !Array.isArray(data15)) {
            if (data15.runId === undefined) {
              const err50 = {
                instancePath: instancePath + "/runs/" + i0,
                schemaPath: "#/properties/runs/items/required",
                keyword: "required",
                params: { missingProperty: "runId" },
                message: "must have required property '" + "runId" + "'",
              };
              if (vErrors === null) {
                vErrors = [err50];
              } else {
                vErrors.push(err50);
              }
              errors++;
            }
            if (data15.tryNumber === undefined) {
              const err51 = {
                instancePath: instancePath + "/runs/" + i0,
                schemaPath: "#/properties/runs/items/required",
                keyword: "required",
                params: { missingProperty: "tryNumber" },
                message: "must have required property '" + "tryNumber" + "'",
              };
              if (vErrors === null) {
                vErrors = [err51];
              } else {
                vErrors.push(err51);
              }
              errors++;
            }
            if (data15.part === undefined) {
              const err52 = {
                instancePath: instancePath + "/runs/" + i0,
                schemaPath: "#/properties/runs/items/required",
                keyword: "required",
                params: { missingProperty: "part" },
                message: "must have required property '" + "part" + "'",
              };
              if (vErrors === null) {
                vErrors = [err52];
              } else {
                vErrors.push(err52);
              }
              errors++;
            }
            if (data15.purpose === undefined) {
              const err53 = {
                instancePath: instancePath + "/runs/" + i0,
                schemaPath: "#/properties/runs/items/required",
                keyword: "required",
                params: { missingProperty: "purpose" },
                message: "must have required property '" + "purpose" + "'",
              };
              if (vErrors === null) {
                vErrors = [err53];
              } else {
                vErrors.push(err53);
              }
              errors++;
            }
            if (data15.result === undefined) {
              const err54 = {
                instancePath: instancePath + "/runs/" + i0,
                schemaPath: "#/properties/runs/items/required",
                keyword: "required",
                params: { missingProperty: "result" },
                message: "must have required property '" + "result" + "'",
              };
              if (vErrors === null) {
                vErrors = [err54];
              } else {
                vErrors.push(err54);
              }
              errors++;
            }
            if (data15.program === undefined) {
              const err55 = {
                instancePath: instancePath + "/runs/" + i0,
                schemaPath: "#/properties/runs/items/required",
                keyword: "required",
                params: { missingProperty: "program" },
                message: "must have required property '" + "program" + "'",
              };
              if (vErrors === null) {
                vErrors = [err55];
              } else {
                vErrors.push(err55);
              }
              errors++;
            }
            if (data15.model === undefined) {
              const err56 = {
                instancePath: instancePath + "/runs/" + i0,
                schemaPath: "#/properties/runs/items/required",
                keyword: "required",
                params: { missingProperty: "model" },
                message: "must have required property '" + "model" + "'",
              };
              if (vErrors === null) {
                vErrors = [err56];
              } else {
                vErrors.push(err56);
              }
              errors++;
            }
            if (data15.startedAt === undefined) {
              const err57 = {
                instancePath: instancePath + "/runs/" + i0,
                schemaPath: "#/properties/runs/items/required",
                keyword: "required",
                params: { missingProperty: "startedAt" },
                message: "must have required property '" + "startedAt" + "'",
              };
              if (vErrors === null) {
                vErrors = [err57];
              } else {
                vErrors.push(err57);
              }
              errors++;
            }
            if (data15.endedAt === undefined) {
              const err58 = {
                instancePath: instancePath + "/runs/" + i0,
                schemaPath: "#/properties/runs/items/required",
                keyword: "required",
                params: { missingProperty: "endedAt" },
                message: "must have required property '" + "endedAt" + "'",
              };
              if (vErrors === null) {
                vErrors = [err58];
              } else {
                vErrors.push(err58);
              }
              errors++;
            }
            if (data15.state === undefined) {
              const err59 = {
                instancePath: instancePath + "/runs/" + i0,
                schemaPath: "#/properties/runs/items/required",
                keyword: "required",
                params: { missingProperty: "state" },
                message: "must have required property '" + "state" + "'",
              };
              if (vErrors === null) {
                vErrors = [err59];
              } else {
                vErrors.push(err59);
              }
              errors++;
            }
            if (data15.reason === undefined) {
              const err60 = {
                instancePath: instancePath + "/runs/" + i0,
                schemaPath: "#/properties/runs/items/required",
                keyword: "required",
                params: { missingProperty: "reason" },
                message: "must have required property '" + "reason" + "'",
              };
              if (vErrors === null) {
                vErrors = [err60];
              } else {
                vErrors.push(err60);
              }
              errors++;
            }
            if (data15.newInputTokens === undefined) {
              const err61 = {
                instancePath: instancePath + "/runs/" + i0,
                schemaPath: "#/properties/runs/items/required",
                keyword: "required",
                params: { missingProperty: "newInputTokens" },
                message: "must have required property '" + "newInputTokens" + "'",
              };
              if (vErrors === null) {
                vErrors = [err61];
              } else {
                vErrors.push(err61);
              }
              errors++;
            }
            if (data15.cachedInputTokens === undefined) {
              const err62 = {
                instancePath: instancePath + "/runs/" + i0,
                schemaPath: "#/properties/runs/items/required",
                keyword: "required",
                params: { missingProperty: "cachedInputTokens" },
                message: "must have required property '" + "cachedInputTokens" + "'",
              };
              if (vErrors === null) {
                vErrors = [err62];
              } else {
                vErrors.push(err62);
              }
              errors++;
            }
            if (data15.outputTokens === undefined) {
              const err63 = {
                instancePath: instancePath + "/runs/" + i0,
                schemaPath: "#/properties/runs/items/required",
                keyword: "required",
                params: { missingProperty: "outputTokens" },
                message: "must have required property '" + "outputTokens" + "'",
              };
              if (vErrors === null) {
                vErrors = [err63];
              } else {
                vErrors.push(err63);
              }
              errors++;
            }
            if (data15.pricedUsd === undefined) {
              const err64 = {
                instancePath: instancePath + "/runs/" + i0,
                schemaPath: "#/properties/runs/items/required",
                keyword: "required",
                params: { missingProperty: "pricedUsd" },
                message: "must have required property '" + "pricedUsd" + "'",
              };
              if (vErrors === null) {
                vErrors = [err64];
              } else {
                vErrors.push(err64);
              }
              errors++;
            }
            if (data15.atMost === undefined) {
              const err65 = {
                instancePath: instancePath + "/runs/" + i0,
                schemaPath: "#/properties/runs/items/required",
                keyword: "required",
                params: { missingProperty: "atMost" },
                message: "must have required property '" + "atMost" + "'",
              };
              if (vErrors === null) {
                vErrors = [err65];
              } else {
                vErrors.push(err65);
              }
              errors++;
            }
            if (data15.countsComplete === undefined) {
              const err66 = {
                instancePath: instancePath + "/runs/" + i0,
                schemaPath: "#/properties/runs/items/required",
                keyword: "required",
                params: { missingProperty: "countsComplete" },
                message: "must have required property '" + "countsComplete" + "'",
              };
              if (vErrors === null) {
                vErrors = [err66];
              } else {
                vErrors.push(err66);
              }
              errors++;
            }
            if (data15.unpriced === undefined) {
              const err67 = {
                instancePath: instancePath + "/runs/" + i0,
                schemaPath: "#/properties/runs/items/required",
                keyword: "required",
                params: { missingProperty: "unpriced" },
                message: "must have required property '" + "unpriced" + "'",
              };
              if (vErrors === null) {
                vErrors = [err67];
              } else {
                vErrors.push(err67);
              }
              errors++;
            }
            for (const key2 in data15) {
              if (!func1.call(schema38.properties.runs.items.properties, key2)) {
                const err68 = {
                  instancePath: instancePath + "/runs/" + i0,
                  schemaPath: "#/properties/runs/items/additionalProperties",
                  keyword: "additionalProperties",
                  params: { additionalProperty: key2 },
                  message: "must NOT have additional properties",
                };
                if (vErrors === null) {
                  vErrors = [err68];
                } else {
                  vErrors.push(err68);
                }
                errors++;
              }
            }
            if (data15.runId !== undefined) {
              let data16 = data15.runId;
              if (typeof data16 === "string") {
                if (!pattern4.test(data16)) {
                  const err69 = {
                    instancePath: instancePath + "/runs/" + i0 + "/runId",
                    schemaPath: "urn:factory:common:RunId:1/pattern",
                    keyword: "pattern",
                    params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                    message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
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
                  instancePath: instancePath + "/runs/" + i0 + "/runId",
                  schemaPath: "urn:factory:common:RunId:1/type",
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
            if (data15.tryNumber !== undefined) {
              let data17 = data15.tryNumber;
              if (
                !(typeof data17 == "number" && !(data17 % 1) && !isNaN(data17) && isFinite(data17)) &&
                data17 !== null
              ) {
                const err71 = {
                  instancePath: instancePath + "/runs/" + i0 + "/tryNumber",
                  schemaPath: "#/properties/runs/items/properties/tryNumber/type",
                  keyword: "type",
                  params: { type: schema38.properties.runs.items.properties.tryNumber.type },
                  message: "must be integer,null",
                };
                if (vErrors === null) {
                  vErrors = [err71];
                } else {
                  vErrors.push(err71);
                }
                errors++;
              }
              if (typeof data17 == "number" && isFinite(data17)) {
                if (data17 > 9007199254740991 || isNaN(data17)) {
                  const err72 = {
                    instancePath: instancePath + "/runs/" + i0 + "/tryNumber",
                    schemaPath: "#/properties/runs/items/properties/tryNumber/maximum",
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
                if (data17 < 1 || isNaN(data17)) {
                  const err73 = {
                    instancePath: instancePath + "/runs/" + i0 + "/tryNumber",
                    schemaPath: "#/properties/runs/items/properties/tryNumber/minimum",
                    keyword: "minimum",
                    params: { comparison: ">=", limit: 1 },
                    message: "must be >= 1",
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
            if (data15.purpose !== undefined) {
              let data18 = data15.purpose;
              if (typeof data18 === "string") {
                if (func3(data18) > 64) {
                  const err74 = {
                    instancePath: instancePath + "/runs/" + i0 + "/purpose",
                    schemaPath: "#/properties/runs/items/properties/purpose/maxLength",
                    keyword: "maxLength",
                    params: { limit: 64 },
                    message: "must NOT have more than 64 characters",
                  };
                  if (vErrors === null) {
                    vErrors = [err74];
                  } else {
                    vErrors.push(err74);
                  }
                  errors++;
                }
                if (func3(data18) < 1) {
                  const err75 = {
                    instancePath: instancePath + "/runs/" + i0 + "/purpose",
                    schemaPath: "#/properties/runs/items/properties/purpose/minLength",
                    keyword: "minLength",
                    params: { limit: 1 },
                    message: "must NOT have fewer than 1 characters",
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
                  instancePath: instancePath + "/runs/" + i0 + "/purpose",
                  schemaPath: "#/properties/runs/items/properties/purpose/type",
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
            if (data15.result !== undefined) {
              let data19 = data15.result;
              if (typeof data19 === "string") {
                if (func3(data19) > 64) {
                  const err77 = {
                    instancePath: instancePath + "/runs/" + i0 + "/result",
                    schemaPath: "#/properties/runs/items/properties/result/maxLength",
                    keyword: "maxLength",
                    params: { limit: 64 },
                    message: "must NOT have more than 64 characters",
                  };
                  if (vErrors === null) {
                    vErrors = [err77];
                  } else {
                    vErrors.push(err77);
                  }
                  errors++;
                }
                if (func3(data19) < 1) {
                  const err78 = {
                    instancePath: instancePath + "/runs/" + i0 + "/result",
                    schemaPath: "#/properties/runs/items/properties/result/minLength",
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
              } else {
                const err79 = {
                  instancePath: instancePath + "/runs/" + i0 + "/result",
                  schemaPath: "#/properties/runs/items/properties/result/type",
                  keyword: "type",
                  params: { type: "string" },
                  message: "must be string",
                };
                if (vErrors === null) {
                  vErrors = [err79];
                } else {
                  vErrors.push(err79);
                }
                errors++;
              }
            }
            if (data15.part !== undefined) {
              let data20 = data15.part;
              if (
                !(
                  data20 === "wrote" ||
                  data20 === "reviewed" ||
                  data20 === "planned" ||
                  data20 === "helped" ||
                  data20 === null
                )
              ) {
                const err80 = {
                  instancePath: instancePath + "/runs/" + i0 + "/part",
                  schemaPath: "#/properties/runs/items/properties/part/enum",
                  keyword: "enum",
                  params: { allowedValues: schema38.properties.runs.items.properties.part.enum },
                  message: "must be equal to one of the allowed values",
                };
                if (vErrors === null) {
                  vErrors = [err80];
                } else {
                  vErrors.push(err80);
                }
                errors++;
              }
            }
            if (data15.program !== undefined) {
              let data21 = data15.program;
              if (typeof data21 !== "string" && data21 !== null) {
                const err81 = {
                  instancePath: instancePath + "/runs/" + i0 + "/program",
                  schemaPath: "#/properties/runs/items/properties/program/type",
                  keyword: "type",
                  params: { type: schema38.properties.runs.items.properties.program.type },
                  message: "must be string,null",
                };
                if (vErrors === null) {
                  vErrors = [err81];
                } else {
                  vErrors.push(err81);
                }
                errors++;
              }
              if (typeof data21 === "string") {
                if (!pattern4.test(data21)) {
                  const err82 = {
                    instancePath: instancePath + "/runs/" + i0 + "/program",
                    schemaPath: "#/properties/runs/items/properties/program/pattern",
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
              }
            }
            if (data15.model !== undefined) {
              let data22 = data15.model;
              if (typeof data22 !== "string" && data22 !== null) {
                const err83 = {
                  instancePath: instancePath + "/runs/" + i0 + "/model",
                  schemaPath: "#/properties/runs/items/properties/model/type",
                  keyword: "type",
                  params: { type: schema38.properties.runs.items.properties.model.type },
                  message: "must be string,null",
                };
                if (vErrors === null) {
                  vErrors = [err83];
                } else {
                  vErrors.push(err83);
                }
                errors++;
              }
            }
            if (data15.startedAt !== undefined) {
              let data23 = data15.startedAt;
              if (typeof data23 !== "string" && data23 !== null) {
                const err84 = {
                  instancePath: instancePath + "/runs/" + i0 + "/startedAt",
                  schemaPath: "#/properties/runs/items/properties/startedAt/type",
                  keyword: "type",
                  params: { type: schema38.properties.runs.items.properties.startedAt.type },
                  message: "must be string,null",
                };
                if (vErrors === null) {
                  vErrors = [err84];
                } else {
                  vErrors.push(err84);
                }
                errors++;
              }
              if (typeof data23 === "string") {
                if (!pattern11.test(data23)) {
                  const err85 = {
                    instancePath: instancePath + "/runs/" + i0 + "/startedAt",
                    schemaPath: "#/properties/runs/items/properties/startedAt/pattern",
                    keyword: "pattern",
                    params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" },
                    message: 'must match pattern "' + "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" + '"',
                  };
                  if (vErrors === null) {
                    vErrors = [err85];
                  } else {
                    vErrors.push(err85);
                  }
                  errors++;
                }
                if (!formats0(data23)) {
                  const err86 = {
                    instancePath: instancePath + "/runs/" + i0 + "/startedAt",
                    schemaPath: "#/properties/runs/items/properties/startedAt/format",
                    keyword: "format",
                    params: { format: "date-time" },
                    message: 'must match format "' + "date-time" + '"',
                  };
                  if (vErrors === null) {
                    vErrors = [err86];
                  } else {
                    vErrors.push(err86);
                  }
                  errors++;
                }
              }
            }
            if (data15.endedAt !== undefined) {
              let data24 = data15.endedAt;
              if (typeof data24 !== "string" && data24 !== null) {
                const err87 = {
                  instancePath: instancePath + "/runs/" + i0 + "/endedAt",
                  schemaPath: "#/properties/runs/items/properties/endedAt/type",
                  keyword: "type",
                  params: { type: schema38.properties.runs.items.properties.endedAt.type },
                  message: "must be string,null",
                };
                if (vErrors === null) {
                  vErrors = [err87];
                } else {
                  vErrors.push(err87);
                }
                errors++;
              }
              if (typeof data24 === "string") {
                if (!pattern11.test(data24)) {
                  const err88 = {
                    instancePath: instancePath + "/runs/" + i0 + "/endedAt",
                    schemaPath: "#/properties/runs/items/properties/endedAt/pattern",
                    keyword: "pattern",
                    params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" },
                    message: 'must match pattern "' + "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" + '"',
                  };
                  if (vErrors === null) {
                    vErrors = [err88];
                  } else {
                    vErrors.push(err88);
                  }
                  errors++;
                }
                if (!formats0(data24)) {
                  const err89 = {
                    instancePath: instancePath + "/runs/" + i0 + "/endedAt",
                    schemaPath: "#/properties/runs/items/properties/endedAt/format",
                    keyword: "format",
                    params: { format: "date-time" },
                    message: 'must match format "' + "date-time" + '"',
                  };
                  if (vErrors === null) {
                    vErrors = [err89];
                  } else {
                    vErrors.push(err89);
                  }
                  errors++;
                }
              }
            }
            if (data15.state !== undefined) {
              let data25 = data15.state;
              if (typeof data25 === "string") {
                if (!pattern4.test(data25)) {
                  const err90 = {
                    instancePath: instancePath + "/runs/" + i0 + "/state",
                    schemaPath: "urn:factory:common:Id:1/pattern",
                    keyword: "pattern",
                    params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                    message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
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
                  instancePath: instancePath + "/runs/" + i0 + "/state",
                  schemaPath: "urn:factory:common:Id:1/type",
                  keyword: "type",
                  params: { type: "string" },
                  message: "must be string",
                };
                if (vErrors === null) {
                  vErrors = [err91];
                } else {
                  vErrors.push(err91);
                }
                errors++;
              }
            }
            if (data15.reason !== undefined) {
              let data26 = data15.reason;
              if (typeof data26 !== "string" && data26 !== null) {
                const err92 = {
                  instancePath: instancePath + "/runs/" + i0 + "/reason",
                  schemaPath: "#/properties/runs/items/properties/reason/type",
                  keyword: "type",
                  params: { type: schema38.properties.runs.items.properties.reason.type },
                  message: "must be string,null",
                };
                if (vErrors === null) {
                  vErrors = [err92];
                } else {
                  vErrors.push(err92);
                }
                errors++;
              }
              if (typeof data26 === "string") {
                if (!pattern4.test(data26)) {
                  const err93 = {
                    instancePath: instancePath + "/runs/" + i0 + "/reason",
                    schemaPath: "#/properties/runs/items/properties/reason/pattern",
                    keyword: "pattern",
                    params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                    message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                  };
                  if (vErrors === null) {
                    vErrors = [err93];
                  } else {
                    vErrors.push(err93);
                  }
                  errors++;
                }
              }
            }
            if (data15.newInputTokens !== undefined) {
              let data27 = data15.newInputTokens;
              if (typeof data27 !== "string" && data27 !== null) {
                const err94 = {
                  instancePath: instancePath + "/runs/" + i0 + "/newInputTokens",
                  schemaPath: "#/properties/runs/items/properties/newInputTokens/type",
                  keyword: "type",
                  params: { type: schema38.properties.runs.items.properties.newInputTokens.type },
                  message: "must be string,null",
                };
                if (vErrors === null) {
                  vErrors = [err94];
                } else {
                  vErrors.push(err94);
                }
                errors++;
              }
              if (typeof data27 === "string") {
                if (!pattern7.test(data27)) {
                  const err95 = {
                    instancePath: instancePath + "/runs/" + i0 + "/newInputTokens",
                    schemaPath: "#/properties/runs/items/properties/newInputTokens/pattern",
                    keyword: "pattern",
                    params: { pattern: "^[0-9]+$" },
                    message: 'must match pattern "' + "^[0-9]+$" + '"',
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
            if (data15.cachedInputTokens !== undefined) {
              let data28 = data15.cachedInputTokens;
              if (typeof data28 !== "string" && data28 !== null) {
                const err96 = {
                  instancePath: instancePath + "/runs/" + i0 + "/cachedInputTokens",
                  schemaPath: "#/properties/runs/items/properties/cachedInputTokens/type",
                  keyword: "type",
                  params: { type: schema38.properties.runs.items.properties.cachedInputTokens.type },
                  message: "must be string,null",
                };
                if (vErrors === null) {
                  vErrors = [err96];
                } else {
                  vErrors.push(err96);
                }
                errors++;
              }
              if (typeof data28 === "string") {
                if (!pattern7.test(data28)) {
                  const err97 = {
                    instancePath: instancePath + "/runs/" + i0 + "/cachedInputTokens",
                    schemaPath: "#/properties/runs/items/properties/cachedInputTokens/pattern",
                    keyword: "pattern",
                    params: { pattern: "^[0-9]+$" },
                    message: 'must match pattern "' + "^[0-9]+$" + '"',
                  };
                  if (vErrors === null) {
                    vErrors = [err97];
                  } else {
                    vErrors.push(err97);
                  }
                  errors++;
                }
              }
            }
            if (data15.outputTokens !== undefined) {
              let data29 = data15.outputTokens;
              if (typeof data29 !== "string" && data29 !== null) {
                const err98 = {
                  instancePath: instancePath + "/runs/" + i0 + "/outputTokens",
                  schemaPath: "#/properties/runs/items/properties/outputTokens/type",
                  keyword: "type",
                  params: { type: schema38.properties.runs.items.properties.outputTokens.type },
                  message: "must be string,null",
                };
                if (vErrors === null) {
                  vErrors = [err98];
                } else {
                  vErrors.push(err98);
                }
                errors++;
              }
              if (typeof data29 === "string") {
                if (!pattern7.test(data29)) {
                  const err99 = {
                    instancePath: instancePath + "/runs/" + i0 + "/outputTokens",
                    schemaPath: "#/properties/runs/items/properties/outputTokens/pattern",
                    keyword: "pattern",
                    params: { pattern: "^[0-9]+$" },
                    message: 'must match pattern "' + "^[0-9]+$" + '"',
                  };
                  if (vErrors === null) {
                    vErrors = [err99];
                  } else {
                    vErrors.push(err99);
                  }
                  errors++;
                }
              }
            }
            if (data15.pricedUsd !== undefined) {
              let data30 = data15.pricedUsd;
              if (typeof data30 !== "string" && data30 !== null) {
                const err100 = {
                  instancePath: instancePath + "/runs/" + i0 + "/pricedUsd",
                  schemaPath: "#/properties/runs/items/properties/pricedUsd/type",
                  keyword: "type",
                  params: { type: schema38.properties.runs.items.properties.pricedUsd.type },
                  message: "must be string,null",
                };
                if (vErrors === null) {
                  vErrors = [err100];
                } else {
                  vErrors.push(err100);
                }
                errors++;
              }
              if (typeof data30 === "string") {
                if (!pattern8.test(data30)) {
                  const err101 = {
                    instancePath: instancePath + "/runs/" + i0 + "/pricedUsd",
                    schemaPath: "#/properties/runs/items/properties/pricedUsd/pattern",
                    keyword: "pattern",
                    params: { pattern: "^[0-9]+\\.[0-9]{2}$" },
                    message: 'must match pattern "' + "^[0-9]+\\.[0-9]{2}$" + '"',
                  };
                  if (vErrors === null) {
                    vErrors = [err101];
                  } else {
                    vErrors.push(err101);
                  }
                  errors++;
                }
              }
            }
            if (data15.atMost !== undefined) {
              if (typeof data15.atMost !== "boolean") {
                const err102 = {
                  instancePath: instancePath + "/runs/" + i0 + "/atMost",
                  schemaPath: "#/properties/runs/items/properties/atMost/type",
                  keyword: "type",
                  params: { type: "boolean" },
                  message: "must be boolean",
                };
                if (vErrors === null) {
                  vErrors = [err102];
                } else {
                  vErrors.push(err102);
                }
                errors++;
              }
            }
            if (data15.countsComplete !== undefined) {
              if (typeof data15.countsComplete !== "boolean") {
                const err103 = {
                  instancePath: instancePath + "/runs/" + i0 + "/countsComplete",
                  schemaPath: "#/properties/runs/items/properties/countsComplete/type",
                  keyword: "type",
                  params: { type: "boolean" },
                  message: "must be boolean",
                };
                if (vErrors === null) {
                  vErrors = [err103];
                } else {
                  vErrors.push(err103);
                }
                errors++;
              }
            }
            if (data15.unpriced !== undefined) {
              if (typeof data15.unpriced !== "boolean") {
                const err104 = {
                  instancePath: instancePath + "/runs/" + i0 + "/unpriced",
                  schemaPath: "#/properties/runs/items/properties/unpriced/type",
                  keyword: "type",
                  params: { type: "boolean" },
                  message: "must be boolean",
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
              instancePath: instancePath + "/runs/" + i0,
              schemaPath: "#/properties/runs/items/type",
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
        }
      } else {
        const err106 = {
          instancePath: instancePath + "/runs",
          schemaPath: "#/properties/runs/type",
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
  } else {
    const err107 = {
      instancePath,
      schemaPath: "#/type",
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
  validate21.errors = vErrors;
  return errors === 0;
}
validate21.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateMeasurementQuality = validate22;
const schema44 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:usage:MeasurementQuality:1",
  title: "MeasurementQuality",
  description:
    "The one shared measurement-quality enum. measured is a verified direct measurement; reported is a provider or harness assertion with no independent measurement; estimated is an inferred quantity. Quality, availability and freshness are independent.",
  type: "string",
  enum: ["measured", "reported", "estimated"],
};
function validate22(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:usage:MeasurementQuality:1" */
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
  if (!(data === "measured" || data === "reported" || data === "estimated")) {
    const err1 = {
      instancePath,
      schemaPath: "#/enum",
      keyword: "enum",
      params: { allowedValues: schema44.enum },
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
export const validateObservationDisposition = validate23;
const schema45 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:usage:ObservationDisposition:1",
  title: "ObservationDisposition",
  $comment:
    "lifecycle: draft. The design names this shape without fields; the owning feature sets the final fields before it moves to published.",
  description:
    "The result of usage.observe.v1: the observation was accepted at a revision, or it is older than, or the same as, the current one, which stays. Two observations are never added together.",
  type: "object",
  discriminator: { propertyName: "variant" },
  oneOf: [
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "revision"],
      properties: {
        variant: { const: "accepted" },
        revision: { type: "integer", minimum: 0, maximum: 9007199254740991 },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "currentRevision"],
      properties: {
        variant: { const: "superseded" },
        currentRevision: { type: "integer", minimum: 0, maximum: 9007199254740991 },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "currentRevision"],
      properties: {
        variant: { const: "duplicate" },
        currentRevision: { type: "integer", minimum: 0, maximum: 9007199254740991 },
      },
    },
  ],
};
function validate23(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:usage:ObservationDisposition:1" */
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
      if (tag0 === "accepted") {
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
          if (data.revision === undefined) {
            const err1 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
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
          for (const key0 in data) {
            if (!(key0 === "variant" || key0 === "revision")) {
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
            if ("accepted" !== data.variant) {
              const err3 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/0/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "accepted" },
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
          if (data.revision !== undefined) {
            let data1 = data.revision;
            if (!(typeof data1 == "number" && !(data1 % 1) && !isNaN(data1) && isFinite(data1))) {
              const err4 = {
                instancePath: instancePath + "/revision",
                schemaPath: "#/oneOf/0/properties/revision/type",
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
            if (typeof data1 == "number" && isFinite(data1)) {
              if (data1 > 9007199254740991 || isNaN(data1)) {
                const err5 = {
                  instancePath: instancePath + "/revision",
                  schemaPath: "#/oneOf/0/properties/revision/maximum",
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
              if (data1 < 0 || isNaN(data1)) {
                const err6 = {
                  instancePath: instancePath + "/revision",
                  schemaPath: "#/oneOf/0/properties/revision/minimum",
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
      } else if (tag0 === "superseded") {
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
          if (data.currentRevision === undefined) {
            const err9 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "currentRevision" },
              message: "must have required property '" + "currentRevision" + "'",
            };
            if (vErrors === null) {
              vErrors = [err9];
            } else {
              vErrors.push(err9);
            }
            errors++;
          }
          for (const key1 in data) {
            if (!(key1 === "variant" || key1 === "currentRevision")) {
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
            if ("superseded" !== data.variant) {
              const err11 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/1/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "superseded" },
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
          if (data.currentRevision !== undefined) {
            let data3 = data.currentRevision;
            if (!(typeof data3 == "number" && !(data3 % 1) && !isNaN(data3) && isFinite(data3))) {
              const err12 = {
                instancePath: instancePath + "/currentRevision",
                schemaPath: "#/oneOf/1/properties/currentRevision/type",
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
                  instancePath: instancePath + "/currentRevision",
                  schemaPath: "#/oneOf/1/properties/currentRevision/maximum",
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
              if (data3 < 0 || isNaN(data3)) {
                const err14 = {
                  instancePath: instancePath + "/currentRevision",
                  schemaPath: "#/oneOf/1/properties/currentRevision/minimum",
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
      } else if (tag0 === "duplicate") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.variant === undefined) {
            const err16 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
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
          if (data.currentRevision === undefined) {
            const err17 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
              keyword: "required",
              params: { missingProperty: "currentRevision" },
              message: "must have required property '" + "currentRevision" + "'",
            };
            if (vErrors === null) {
              vErrors = [err17];
            } else {
              vErrors.push(err17);
            }
            errors++;
          }
          for (const key2 in data) {
            if (!(key2 === "variant" || key2 === "currentRevision")) {
              const err18 = {
                instancePath,
                schemaPath: "#/oneOf/2/additionalProperties",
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
          if (data.variant !== undefined) {
            if ("duplicate" !== data.variant) {
              const err19 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/2/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "duplicate" },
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
          if (data.currentRevision !== undefined) {
            let data5 = data.currentRevision;
            if (!(typeof data5 == "number" && !(data5 % 1) && !isNaN(data5) && isFinite(data5))) {
              const err20 = {
                instancePath: instancePath + "/currentRevision",
                schemaPath: "#/oneOf/2/properties/currentRevision/type",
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
            if (typeof data5 == "number" && isFinite(data5)) {
              if (data5 > 9007199254740991 || isNaN(data5)) {
                const err21 = {
                  instancePath: instancePath + "/currentRevision",
                  schemaPath: "#/oneOf/2/properties/currentRevision/maximum",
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
              if (data5 < 0 || isNaN(data5)) {
                const err22 = {
                  instancePath: instancePath + "/currentRevision",
                  schemaPath: "#/oneOf/2/properties/currentRevision/minimum",
                  keyword: "minimum",
                  params: { comparison: ">=", limit: 0 },
                  message: "must be >= 0",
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
            schemaPath: "#/oneOf/2/type",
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
          instancePath,
          schemaPath: "#/discriminator",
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
        instancePath,
        schemaPath: "#/discriminator",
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
  validate23.errors = vErrors;
  evaluated0.props = props0;
  return errors === 0;
}
validate23.evaluated = { dynamicProps: true, dynamicItems: false };
export const validateProjectSpend = validate24;
const schema46 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:usage:ProjectSpend:1",
  title: "ProjectSpend",
  description:
    "One snapshot of the owner's project. The same dated price list applies to all months. Each ticket groups its starts by connector and source object. Tickets are newest first by last start. Unlinked starts are newest first by first transition. Project totals and months include all starts.",
  type: "object",
  additionalProperties: false,
  required: ["projectId", "priceListDate", "total", "months", "tickets", "unlinked"],
  properties: {
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    priceListDate: { type: "string", pattern: "^[0-9]{4}-[0-9]{2}-[0-9]{2}$" },
    total: { $ref: "urn:factory:usage:SpendSubtotal:1" },
    months: { type: "array", items: { $ref: "urn:factory:usage:SpendMonth:1" } },
    omitted: {
      description: "Number of tickets and unlinked starts left out of the two lists combined. Absent when none.",
      type: "integer",
      minimum: 0,
      maximum: 9007199254740991,
    },
    tickets: {
      type: "array",
      maxItems: 500,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["connectorId", "sourceObjectId", "ticketIdentifier", "total", "months", "starts"],
        properties: {
          connectorId: { $ref: "urn:factory:common:Id:1" },
          sourceObjectId: { $ref: "urn:factory:common:Id:1" },
          ticketIdentifier: { $ref: "urn:factory:common:Id:1" },
          total: { $ref: "urn:factory:usage:SpendSubtotal:1" },
          months: { type: "array", items: { $ref: "urn:factory:usage:SpendMonth:1" } },
          starts: { type: "array", minItems: 1, items: { $ref: "urn:factory:usage:SpendStart:1" } },
        },
      },
    },
    unlinked: { type: "array", maxItems: 500, items: { $ref: "urn:factory:usage:SpendStart:1" } },
  },
};
const schema49 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:usage:SpendMonth:1",
  title: "SpendMonth",
  description: "UTC month of admission, falling back to report receipt, then null when neither time is known.",
  type: "object",
  additionalProperties: false,
  required: ["month", "total"],
  properties: {
    month: { type: ["string", "null"], pattern: "^[0-9]{4}-(0[1-9]|1[0-2])$" },
    total: { $ref: "urn:factory:usage:SpendSubtotal:1" },
  },
};
const pattern38 = new RegExp("^[0-9]{4}-(0[1-9]|1[0-2])$", "u");
function validate25(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:usage:SpendMonth:1" */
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
    if (data.month === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "month" },
        message: "must have required property '" + "month" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.total === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "total" },
        message: "must have required property '" + "total" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "month" || key0 === "total")) {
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
    if (data.month !== undefined) {
      let data0 = data.month;
      if (typeof data0 !== "string" && data0 !== null) {
        const err3 = {
          instancePath: instancePath + "/month",
          schemaPath: "#/properties/month/type",
          keyword: "type",
          params: { type: schema49.properties.month.type },
          message: "must be string,null",
        };
        if (vErrors === null) {
          vErrors = [err3];
        } else {
          vErrors.push(err3);
        }
        errors++;
      }
      if (typeof data0 === "string") {
        if (!pattern38.test(data0)) {
          const err4 = {
            instancePath: instancePath + "/month",
            schemaPath: "#/properties/month/pattern",
            keyword: "pattern",
            params: { pattern: "^[0-9]{4}-(0[1-9]|1[0-2])$" },
            message: 'must match pattern "' + "^[0-9]{4}-(0[1-9]|1[0-2])$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err4];
          } else {
            vErrors.push(err4);
          }
          errors++;
        }
      }
    }
    if (data.total !== undefined) {
      let data1 = data.total;
      if (data1 && typeof data1 == "object" && !Array.isArray(data1)) {
        if (data1.tokens === undefined) {
          const err5 = {
            instancePath: instancePath + "/total",
            schemaPath: "urn:factory:usage:SpendSubtotal:1/required",
            keyword: "required",
            params: { missingProperty: "tokens" },
            message: "must have required property '" + "tokens" + "'",
          };
          if (vErrors === null) {
            vErrors = [err5];
          } else {
            vErrors.push(err5);
          }
          errors++;
        }
        if (data1.pricedUsd === undefined) {
          const err6 = {
            instancePath: instancePath + "/total",
            schemaPath: "urn:factory:usage:SpendSubtotal:1/required",
            keyword: "required",
            params: { missingProperty: "pricedUsd" },
            message: "must have required property '" + "pricedUsd" + "'",
          };
          if (vErrors === null) {
            vErrors = [err6];
          } else {
            vErrors.push(err6);
          }
          errors++;
        }
        if (data1.atMost === undefined) {
          const err7 = {
            instancePath: instancePath + "/total",
            schemaPath: "urn:factory:usage:SpendSubtotal:1/required",
            keyword: "required",
            params: { missingProperty: "atMost" },
            message: "must have required property '" + "atMost" + "'",
          };
          if (vErrors === null) {
            vErrors = [err7];
          } else {
            vErrors.push(err7);
          }
          errors++;
        }
        if (data1.reports === undefined) {
          const err8 = {
            instancePath: instancePath + "/total",
            schemaPath: "urn:factory:usage:SpendSubtotal:1/required",
            keyword: "required",
            params: { missingProperty: "reports" },
            message: "must have required property '" + "reports" + "'",
          };
          if (vErrors === null) {
            vErrors = [err8];
          } else {
            vErrors.push(err8);
          }
          errors++;
        }
        if (data1.unpricedAttempts === undefined) {
          const err9 = {
            instancePath: instancePath + "/total",
            schemaPath: "urn:factory:usage:SpendSubtotal:1/required",
            keyword: "required",
            params: { missingProperty: "unpricedAttempts" },
            message: "must have required property '" + "unpricedAttempts" + "'",
          };
          if (vErrors === null) {
            vErrors = [err9];
          } else {
            vErrors.push(err9);
          }
          errors++;
        }
        if (data1.receiptDatedReports === undefined) {
          const err10 = {
            instancePath: instancePath + "/total",
            schemaPath: "urn:factory:usage:SpendSubtotal:1/required",
            keyword: "required",
            params: { missingProperty: "receiptDatedReports" },
            message: "must have required property '" + "receiptDatedReports" + "'",
          };
          if (vErrors === null) {
            vErrors = [err10];
          } else {
            vErrors.push(err10);
          }
          errors++;
        }
        if (data1.pendingAttempts === undefined) {
          const err11 = {
            instancePath: instancePath + "/total",
            schemaPath: "urn:factory:usage:SpendSubtotal:1/required",
            keyword: "required",
            params: { missingProperty: "pendingAttempts" },
            message: "must have required property '" + "pendingAttempts" + "'",
          };
          if (vErrors === null) {
            vErrors = [err11];
          } else {
            vErrors.push(err11);
          }
          errors++;
        }
        if (data1.missingAttempts === undefined) {
          const err12 = {
            instancePath: instancePath + "/total",
            schemaPath: "urn:factory:usage:SpendSubtotal:1/required",
            keyword: "required",
            params: { missingProperty: "missingAttempts" },
            message: "must have required property '" + "missingAttempts" + "'",
          };
          if (vErrors === null) {
            vErrors = [err12];
          } else {
            vErrors.push(err12);
          }
          errors++;
        }
        if (data1.legacyTurnsWithoutReports === undefined) {
          const err13 = {
            instancePath: instancePath + "/total",
            schemaPath: "urn:factory:usage:SpendSubtotal:1/required",
            keyword: "required",
            params: { missingProperty: "legacyTurnsWithoutReports" },
            message: "must have required property '" + "legacyTurnsWithoutReports" + "'",
          };
          if (vErrors === null) {
            vErrors = [err13];
          } else {
            vErrors.push(err13);
          }
          errors++;
        }
        for (const key1 in data1) {
          if (!func1.call(schema34.properties, key1)) {
            const err14 = {
              instancePath: instancePath + "/total",
              schemaPath: "urn:factory:usage:SpendSubtotal:1/additionalProperties",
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
        if (data1.tokens !== undefined) {
          let data2 = data1.tokens;
          if (typeof data2 !== "string" && data2 !== null) {
            const err15 = {
              instancePath: instancePath + "/total/tokens",
              schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/tokens/type",
              keyword: "type",
              params: { type: schema34.properties.tokens.type },
              message: "must be string,null",
            };
            if (vErrors === null) {
              vErrors = [err15];
            } else {
              vErrors.push(err15);
            }
            errors++;
          }
          if (typeof data2 === "string") {
            if (!pattern7.test(data2)) {
              const err16 = {
                instancePath: instancePath + "/total/tokens",
                schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/tokens/pattern",
                keyword: "pattern",
                params: { pattern: "^[0-9]+$" },
                message: 'must match pattern "' + "^[0-9]+$" + '"',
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
        if (data1.pricedUsd !== undefined) {
          let data3 = data1.pricedUsd;
          if (typeof data3 !== "string" && data3 !== null) {
            const err17 = {
              instancePath: instancePath + "/total/pricedUsd",
              schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/pricedUsd/type",
              keyword: "type",
              params: { type: schema34.properties.pricedUsd.type },
              message: "must be string,null",
            };
            if (vErrors === null) {
              vErrors = [err17];
            } else {
              vErrors.push(err17);
            }
            errors++;
          }
          if (typeof data3 === "string") {
            if (!pattern8.test(data3)) {
              const err18 = {
                instancePath: instancePath + "/total/pricedUsd",
                schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/pricedUsd/pattern",
                keyword: "pattern",
                params: { pattern: "^[0-9]+\\.[0-9]{2}$" },
                message: 'must match pattern "' + "^[0-9]+\\.[0-9]{2}$" + '"',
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
        if (data1.atMost !== undefined) {
          if (typeof data1.atMost !== "boolean") {
            const err19 = {
              instancePath: instancePath + "/total/atMost",
              schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/atMost/type",
              keyword: "type",
              params: { type: "boolean" },
              message: "must be boolean",
            };
            if (vErrors === null) {
              vErrors = [err19];
            } else {
              vErrors.push(err19);
            }
            errors++;
          }
        }
        if (data1.reports !== undefined) {
          let data5 = data1.reports;
          if (!(typeof data5 == "number" && !(data5 % 1) && !isNaN(data5) && isFinite(data5))) {
            const err20 = {
              instancePath: instancePath + "/total/reports",
              schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/reports/type",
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
          if (typeof data5 == "number" && isFinite(data5)) {
            if (data5 > 9007199254740991 || isNaN(data5)) {
              const err21 = {
                instancePath: instancePath + "/total/reports",
                schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/reports/maximum",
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
            if (data5 < 0 || isNaN(data5)) {
              const err22 = {
                instancePath: instancePath + "/total/reports",
                schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/reports/minimum",
                keyword: "minimum",
                params: { comparison: ">=", limit: 0 },
                message: "must be >= 0",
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
        if (data1.unpricedAttempts !== undefined) {
          let data6 = data1.unpricedAttempts;
          if (!(typeof data6 == "number" && !(data6 % 1) && !isNaN(data6) && isFinite(data6))) {
            const err23 = {
              instancePath: instancePath + "/total/unpricedAttempts",
              schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/unpricedAttempts/type",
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
                instancePath: instancePath + "/total/unpricedAttempts",
                schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/unpricedAttempts/maximum",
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
                instancePath: instancePath + "/total/unpricedAttempts",
                schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/unpricedAttempts/minimum",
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
        if (data1.receiptDatedReports !== undefined) {
          let data7 = data1.receiptDatedReports;
          if (!(typeof data7 == "number" && !(data7 % 1) && !isNaN(data7) && isFinite(data7))) {
            const err26 = {
              instancePath: instancePath + "/total/receiptDatedReports",
              schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/receiptDatedReports/type",
              keyword: "type",
              params: { type: "integer" },
              message: "must be integer",
            };
            if (vErrors === null) {
              vErrors = [err26];
            } else {
              vErrors.push(err26);
            }
            errors++;
          }
          if (typeof data7 == "number" && isFinite(data7)) {
            if (data7 > 9007199254740991 || isNaN(data7)) {
              const err27 = {
                instancePath: instancePath + "/total/receiptDatedReports",
                schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/receiptDatedReports/maximum",
                keyword: "maximum",
                params: { comparison: "<=", limit: 9007199254740991 },
                message: "must be <= 9007199254740991",
              };
              if (vErrors === null) {
                vErrors = [err27];
              } else {
                vErrors.push(err27);
              }
              errors++;
            }
            if (data7 < 0 || isNaN(data7)) {
              const err28 = {
                instancePath: instancePath + "/total/receiptDatedReports",
                schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/receiptDatedReports/minimum",
                keyword: "minimum",
                params: { comparison: ">=", limit: 0 },
                message: "must be >= 0",
              };
              if (vErrors === null) {
                vErrors = [err28];
              } else {
                vErrors.push(err28);
              }
              errors++;
            }
          }
        }
        if (data1.pendingAttempts !== undefined) {
          let data8 = data1.pendingAttempts;
          if (!(typeof data8 == "number" && !(data8 % 1) && !isNaN(data8) && isFinite(data8))) {
            const err29 = {
              instancePath: instancePath + "/total/pendingAttempts",
              schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/pendingAttempts/type",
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
          if (typeof data8 == "number" && isFinite(data8)) {
            if (data8 > 9007199254740991 || isNaN(data8)) {
              const err30 = {
                instancePath: instancePath + "/total/pendingAttempts",
                schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/pendingAttempts/maximum",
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
            if (data8 < 0 || isNaN(data8)) {
              const err31 = {
                instancePath: instancePath + "/total/pendingAttempts",
                schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/pendingAttempts/minimum",
                keyword: "minimum",
                params: { comparison: ">=", limit: 0 },
                message: "must be >= 0",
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
        if (data1.missingAttempts !== undefined) {
          let data9 = data1.missingAttempts;
          if (!(typeof data9 == "number" && !(data9 % 1) && !isNaN(data9) && isFinite(data9))) {
            const err32 = {
              instancePath: instancePath + "/total/missingAttempts",
              schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/missingAttempts/type",
              keyword: "type",
              params: { type: "integer" },
              message: "must be integer",
            };
            if (vErrors === null) {
              vErrors = [err32];
            } else {
              vErrors.push(err32);
            }
            errors++;
          }
          if (typeof data9 == "number" && isFinite(data9)) {
            if (data9 > 9007199254740991 || isNaN(data9)) {
              const err33 = {
                instancePath: instancePath + "/total/missingAttempts",
                schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/missingAttempts/maximum",
                keyword: "maximum",
                params: { comparison: "<=", limit: 9007199254740991 },
                message: "must be <= 9007199254740991",
              };
              if (vErrors === null) {
                vErrors = [err33];
              } else {
                vErrors.push(err33);
              }
              errors++;
            }
            if (data9 < 0 || isNaN(data9)) {
              const err34 = {
                instancePath: instancePath + "/total/missingAttempts",
                schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/missingAttempts/minimum",
                keyword: "minimum",
                params: { comparison: ">=", limit: 0 },
                message: "must be >= 0",
              };
              if (vErrors === null) {
                vErrors = [err34];
              } else {
                vErrors.push(err34);
              }
              errors++;
            }
          }
        }
        if (data1.legacyTurnsWithoutReports !== undefined) {
          let data10 = data1.legacyTurnsWithoutReports;
          if (!(typeof data10 == "number" && !(data10 % 1) && !isNaN(data10) && isFinite(data10))) {
            const err35 = {
              instancePath: instancePath + "/total/legacyTurnsWithoutReports",
              schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/legacyTurnsWithoutReports/type",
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
          if (typeof data10 == "number" && isFinite(data10)) {
            if (data10 > 9007199254740991 || isNaN(data10)) {
              const err36 = {
                instancePath: instancePath + "/total/legacyTurnsWithoutReports",
                schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/legacyTurnsWithoutReports/maximum",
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
            if (data10 < 0 || isNaN(data10)) {
              const err37 = {
                instancePath: instancePath + "/total/legacyTurnsWithoutReports",
                schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/legacyTurnsWithoutReports/minimum",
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
          instancePath: instancePath + "/total",
          schemaPath: "urn:factory:usage:SpendSubtotal:1/type",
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
  validate25.errors = vErrors;
  return errors === 0;
}
validate25.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
const schema55 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:usage:SpendStart:1",
  title: "SpendStart",
  description: "One start with its own limit. An item without a ticket has no try number.",
  type: "object",
  additionalProperties: false,
  required: ["itemId", "tryNumber", "total", "months", "limit", "state", "crossed"],
  properties: {
    itemId: { $ref: "urn:factory:common:ItemId:1" },
    tryNumber: { type: ["integer", "null"], minimum: 1, maximum: 9007199254740991 },
    total: { $ref: "urn:factory:usage:SpendSubtotal:1" },
    months: { type: "array", items: { $ref: "urn:factory:usage:SpendMonth:1" } },
    limit: {
      description:
        "Last admission settings or the latest project settings before admission. Null if unavailable or invalid.",
      type: ["object", "null"],
      additionalProperties: false,
      required: ["unit", "amount", "hard"],
      properties: {
        unit: {
          type: "string",
          pattern: "^[A-Za-z][A-Za-z0-9_]{0,63}$",
          "x-factory-open": true,
          "x-extensible-enum": ["USD", "tokens"],
        },
        amount: { type: "string", pattern: "^[0-9]+(\\.[0-9]+)?$" },
        hard: { type: "boolean" },
      },
    },
    state: {
      type: "string",
      pattern: "^[a-z][a-z0-9_]{0,63}$",
      "x-factory-open": true,
      "x-extensible-enum": ["below", "warning", "reached", "unknown"],
    },
    crossed: {
      description: "Distinct warning fractions reached by reported usage before rounding.",
      type: "array",
      uniqueItems: true,
      "x-factory-set": true,
      items: { type: "number", minimum: 0 },
    },
  },
};
const pattern49 = new RegExp("^[A-Za-z][A-Za-z0-9_]{0,63}$", "u");
const pattern50 = new RegExp("^[0-9]+(\\.[0-9]+)?$", "u");
const pattern51 = new RegExp("^[a-z][a-z0-9_]{0,63}$", "u");
function validate28(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:usage:SpendStart:1" */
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
    if (data.tryNumber === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "tryNumber" },
        message: "must have required property '" + "tryNumber" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.total === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "total" },
        message: "must have required property '" + "total" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.months === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "months" },
        message: "must have required property '" + "months" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.limit === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "limit" },
        message: "must have required property '" + "limit" + "'",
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
    if (data.crossed === undefined) {
      const err6 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "crossed" },
        message: "must have required property '" + "crossed" + "'",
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
          key0 === "itemId" ||
          key0 === "tryNumber" ||
          key0 === "total" ||
          key0 === "months" ||
          key0 === "limit" ||
          key0 === "state" ||
          key0 === "crossed"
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
    if (data.itemId !== undefined) {
      let data0 = data.itemId;
      if (typeof data0 === "string") {
        if (!pattern4.test(data0)) {
          const err8 = {
            instancePath: instancePath + "/itemId",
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
          instancePath: instancePath + "/itemId",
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
    if (data.tryNumber !== undefined) {
      let data1 = data.tryNumber;
      if (!(typeof data1 == "number" && !(data1 % 1) && !isNaN(data1) && isFinite(data1)) && data1 !== null) {
        const err10 = {
          instancePath: instancePath + "/tryNumber",
          schemaPath: "#/properties/tryNumber/type",
          keyword: "type",
          params: { type: schema55.properties.tryNumber.type },
          message: "must be integer,null",
        };
        if (vErrors === null) {
          vErrors = [err10];
        } else {
          vErrors.push(err10);
        }
        errors++;
      }
      if (typeof data1 == "number" && isFinite(data1)) {
        if (data1 > 9007199254740991 || isNaN(data1)) {
          const err11 = {
            instancePath: instancePath + "/tryNumber",
            schemaPath: "#/properties/tryNumber/maximum",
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
        if (data1 < 1 || isNaN(data1)) {
          const err12 = {
            instancePath: instancePath + "/tryNumber",
            schemaPath: "#/properties/tryNumber/minimum",
            keyword: "minimum",
            params: { comparison: ">=", limit: 1 },
            message: "must be >= 1",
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
    if (data.total !== undefined) {
      let data2 = data.total;
      if (data2 && typeof data2 == "object" && !Array.isArray(data2)) {
        if (data2.tokens === undefined) {
          const err13 = {
            instancePath: instancePath + "/total",
            schemaPath: "urn:factory:usage:SpendSubtotal:1/required",
            keyword: "required",
            params: { missingProperty: "tokens" },
            message: "must have required property '" + "tokens" + "'",
          };
          if (vErrors === null) {
            vErrors = [err13];
          } else {
            vErrors.push(err13);
          }
          errors++;
        }
        if (data2.pricedUsd === undefined) {
          const err14 = {
            instancePath: instancePath + "/total",
            schemaPath: "urn:factory:usage:SpendSubtotal:1/required",
            keyword: "required",
            params: { missingProperty: "pricedUsd" },
            message: "must have required property '" + "pricedUsd" + "'",
          };
          if (vErrors === null) {
            vErrors = [err14];
          } else {
            vErrors.push(err14);
          }
          errors++;
        }
        if (data2.atMost === undefined) {
          const err15 = {
            instancePath: instancePath + "/total",
            schemaPath: "urn:factory:usage:SpendSubtotal:1/required",
            keyword: "required",
            params: { missingProperty: "atMost" },
            message: "must have required property '" + "atMost" + "'",
          };
          if (vErrors === null) {
            vErrors = [err15];
          } else {
            vErrors.push(err15);
          }
          errors++;
        }
        if (data2.reports === undefined) {
          const err16 = {
            instancePath: instancePath + "/total",
            schemaPath: "urn:factory:usage:SpendSubtotal:1/required",
            keyword: "required",
            params: { missingProperty: "reports" },
            message: "must have required property '" + "reports" + "'",
          };
          if (vErrors === null) {
            vErrors = [err16];
          } else {
            vErrors.push(err16);
          }
          errors++;
        }
        if (data2.unpricedAttempts === undefined) {
          const err17 = {
            instancePath: instancePath + "/total",
            schemaPath: "urn:factory:usage:SpendSubtotal:1/required",
            keyword: "required",
            params: { missingProperty: "unpricedAttempts" },
            message: "must have required property '" + "unpricedAttempts" + "'",
          };
          if (vErrors === null) {
            vErrors = [err17];
          } else {
            vErrors.push(err17);
          }
          errors++;
        }
        if (data2.receiptDatedReports === undefined) {
          const err18 = {
            instancePath: instancePath + "/total",
            schemaPath: "urn:factory:usage:SpendSubtotal:1/required",
            keyword: "required",
            params: { missingProperty: "receiptDatedReports" },
            message: "must have required property '" + "receiptDatedReports" + "'",
          };
          if (vErrors === null) {
            vErrors = [err18];
          } else {
            vErrors.push(err18);
          }
          errors++;
        }
        if (data2.pendingAttempts === undefined) {
          const err19 = {
            instancePath: instancePath + "/total",
            schemaPath: "urn:factory:usage:SpendSubtotal:1/required",
            keyword: "required",
            params: { missingProperty: "pendingAttempts" },
            message: "must have required property '" + "pendingAttempts" + "'",
          };
          if (vErrors === null) {
            vErrors = [err19];
          } else {
            vErrors.push(err19);
          }
          errors++;
        }
        if (data2.missingAttempts === undefined) {
          const err20 = {
            instancePath: instancePath + "/total",
            schemaPath: "urn:factory:usage:SpendSubtotal:1/required",
            keyword: "required",
            params: { missingProperty: "missingAttempts" },
            message: "must have required property '" + "missingAttempts" + "'",
          };
          if (vErrors === null) {
            vErrors = [err20];
          } else {
            vErrors.push(err20);
          }
          errors++;
        }
        if (data2.legacyTurnsWithoutReports === undefined) {
          const err21 = {
            instancePath: instancePath + "/total",
            schemaPath: "urn:factory:usage:SpendSubtotal:1/required",
            keyword: "required",
            params: { missingProperty: "legacyTurnsWithoutReports" },
            message: "must have required property '" + "legacyTurnsWithoutReports" + "'",
          };
          if (vErrors === null) {
            vErrors = [err21];
          } else {
            vErrors.push(err21);
          }
          errors++;
        }
        for (const key1 in data2) {
          if (!func1.call(schema34.properties, key1)) {
            const err22 = {
              instancePath: instancePath + "/total",
              schemaPath: "urn:factory:usage:SpendSubtotal:1/additionalProperties",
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
        if (data2.tokens !== undefined) {
          let data3 = data2.tokens;
          if (typeof data3 !== "string" && data3 !== null) {
            const err23 = {
              instancePath: instancePath + "/total/tokens",
              schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/tokens/type",
              keyword: "type",
              params: { type: schema34.properties.tokens.type },
              message: "must be string,null",
            };
            if (vErrors === null) {
              vErrors = [err23];
            } else {
              vErrors.push(err23);
            }
            errors++;
          }
          if (typeof data3 === "string") {
            if (!pattern7.test(data3)) {
              const err24 = {
                instancePath: instancePath + "/total/tokens",
                schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/tokens/pattern",
                keyword: "pattern",
                params: { pattern: "^[0-9]+$" },
                message: 'must match pattern "' + "^[0-9]+$" + '"',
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
        if (data2.pricedUsd !== undefined) {
          let data4 = data2.pricedUsd;
          if (typeof data4 !== "string" && data4 !== null) {
            const err25 = {
              instancePath: instancePath + "/total/pricedUsd",
              schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/pricedUsd/type",
              keyword: "type",
              params: { type: schema34.properties.pricedUsd.type },
              message: "must be string,null",
            };
            if (vErrors === null) {
              vErrors = [err25];
            } else {
              vErrors.push(err25);
            }
            errors++;
          }
          if (typeof data4 === "string") {
            if (!pattern8.test(data4)) {
              const err26 = {
                instancePath: instancePath + "/total/pricedUsd",
                schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/pricedUsd/pattern",
                keyword: "pattern",
                params: { pattern: "^[0-9]+\\.[0-9]{2}$" },
                message: 'must match pattern "' + "^[0-9]+\\.[0-9]{2}$" + '"',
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
        if (data2.atMost !== undefined) {
          if (typeof data2.atMost !== "boolean") {
            const err27 = {
              instancePath: instancePath + "/total/atMost",
              schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/atMost/type",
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
        if (data2.reports !== undefined) {
          let data6 = data2.reports;
          if (!(typeof data6 == "number" && !(data6 % 1) && !isNaN(data6) && isFinite(data6))) {
            const err28 = {
              instancePath: instancePath + "/total/reports",
              schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/reports/type",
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
          if (typeof data6 == "number" && isFinite(data6)) {
            if (data6 > 9007199254740991 || isNaN(data6)) {
              const err29 = {
                instancePath: instancePath + "/total/reports",
                schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/reports/maximum",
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
            if (data6 < 0 || isNaN(data6)) {
              const err30 = {
                instancePath: instancePath + "/total/reports",
                schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/reports/minimum",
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
        if (data2.unpricedAttempts !== undefined) {
          let data7 = data2.unpricedAttempts;
          if (!(typeof data7 == "number" && !(data7 % 1) && !isNaN(data7) && isFinite(data7))) {
            const err31 = {
              instancePath: instancePath + "/total/unpricedAttempts",
              schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/unpricedAttempts/type",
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
          if (typeof data7 == "number" && isFinite(data7)) {
            if (data7 > 9007199254740991 || isNaN(data7)) {
              const err32 = {
                instancePath: instancePath + "/total/unpricedAttempts",
                schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/unpricedAttempts/maximum",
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
            if (data7 < 0 || isNaN(data7)) {
              const err33 = {
                instancePath: instancePath + "/total/unpricedAttempts",
                schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/unpricedAttempts/minimum",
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
        if (data2.receiptDatedReports !== undefined) {
          let data8 = data2.receiptDatedReports;
          if (!(typeof data8 == "number" && !(data8 % 1) && !isNaN(data8) && isFinite(data8))) {
            const err34 = {
              instancePath: instancePath + "/total/receiptDatedReports",
              schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/receiptDatedReports/type",
              keyword: "type",
              params: { type: "integer" },
              message: "must be integer",
            };
            if (vErrors === null) {
              vErrors = [err34];
            } else {
              vErrors.push(err34);
            }
            errors++;
          }
          if (typeof data8 == "number" && isFinite(data8)) {
            if (data8 > 9007199254740991 || isNaN(data8)) {
              const err35 = {
                instancePath: instancePath + "/total/receiptDatedReports",
                schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/receiptDatedReports/maximum",
                keyword: "maximum",
                params: { comparison: "<=", limit: 9007199254740991 },
                message: "must be <= 9007199254740991",
              };
              if (vErrors === null) {
                vErrors = [err35];
              } else {
                vErrors.push(err35);
              }
              errors++;
            }
            if (data8 < 0 || isNaN(data8)) {
              const err36 = {
                instancePath: instancePath + "/total/receiptDatedReports",
                schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/receiptDatedReports/minimum",
                keyword: "minimum",
                params: { comparison: ">=", limit: 0 },
                message: "must be >= 0",
              };
              if (vErrors === null) {
                vErrors = [err36];
              } else {
                vErrors.push(err36);
              }
              errors++;
            }
          }
        }
        if (data2.pendingAttempts !== undefined) {
          let data9 = data2.pendingAttempts;
          if (!(typeof data9 == "number" && !(data9 % 1) && !isNaN(data9) && isFinite(data9))) {
            const err37 = {
              instancePath: instancePath + "/total/pendingAttempts",
              schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/pendingAttempts/type",
              keyword: "type",
              params: { type: "integer" },
              message: "must be integer",
            };
            if (vErrors === null) {
              vErrors = [err37];
            } else {
              vErrors.push(err37);
            }
            errors++;
          }
          if (typeof data9 == "number" && isFinite(data9)) {
            if (data9 > 9007199254740991 || isNaN(data9)) {
              const err38 = {
                instancePath: instancePath + "/total/pendingAttempts",
                schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/pendingAttempts/maximum",
                keyword: "maximum",
                params: { comparison: "<=", limit: 9007199254740991 },
                message: "must be <= 9007199254740991",
              };
              if (vErrors === null) {
                vErrors = [err38];
              } else {
                vErrors.push(err38);
              }
              errors++;
            }
            if (data9 < 0 || isNaN(data9)) {
              const err39 = {
                instancePath: instancePath + "/total/pendingAttempts",
                schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/pendingAttempts/minimum",
                keyword: "minimum",
                params: { comparison: ">=", limit: 0 },
                message: "must be >= 0",
              };
              if (vErrors === null) {
                vErrors = [err39];
              } else {
                vErrors.push(err39);
              }
              errors++;
            }
          }
        }
        if (data2.missingAttempts !== undefined) {
          let data10 = data2.missingAttempts;
          if (!(typeof data10 == "number" && !(data10 % 1) && !isNaN(data10) && isFinite(data10))) {
            const err40 = {
              instancePath: instancePath + "/total/missingAttempts",
              schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/missingAttempts/type",
              keyword: "type",
              params: { type: "integer" },
              message: "must be integer",
            };
            if (vErrors === null) {
              vErrors = [err40];
            } else {
              vErrors.push(err40);
            }
            errors++;
          }
          if (typeof data10 == "number" && isFinite(data10)) {
            if (data10 > 9007199254740991 || isNaN(data10)) {
              const err41 = {
                instancePath: instancePath + "/total/missingAttempts",
                schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/missingAttempts/maximum",
                keyword: "maximum",
                params: { comparison: "<=", limit: 9007199254740991 },
                message: "must be <= 9007199254740991",
              };
              if (vErrors === null) {
                vErrors = [err41];
              } else {
                vErrors.push(err41);
              }
              errors++;
            }
            if (data10 < 0 || isNaN(data10)) {
              const err42 = {
                instancePath: instancePath + "/total/missingAttempts",
                schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/missingAttempts/minimum",
                keyword: "minimum",
                params: { comparison: ">=", limit: 0 },
                message: "must be >= 0",
              };
              if (vErrors === null) {
                vErrors = [err42];
              } else {
                vErrors.push(err42);
              }
              errors++;
            }
          }
        }
        if (data2.legacyTurnsWithoutReports !== undefined) {
          let data11 = data2.legacyTurnsWithoutReports;
          if (!(typeof data11 == "number" && !(data11 % 1) && !isNaN(data11) && isFinite(data11))) {
            const err43 = {
              instancePath: instancePath + "/total/legacyTurnsWithoutReports",
              schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/legacyTurnsWithoutReports/type",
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
          if (typeof data11 == "number" && isFinite(data11)) {
            if (data11 > 9007199254740991 || isNaN(data11)) {
              const err44 = {
                instancePath: instancePath + "/total/legacyTurnsWithoutReports",
                schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/legacyTurnsWithoutReports/maximum",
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
            if (data11 < 0 || isNaN(data11)) {
              const err45 = {
                instancePath: instancePath + "/total/legacyTurnsWithoutReports",
                schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/legacyTurnsWithoutReports/minimum",
                keyword: "minimum",
                params: { comparison: ">=", limit: 0 },
                message: "must be >= 0",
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
      } else {
        const err46 = {
          instancePath: instancePath + "/total",
          schemaPath: "urn:factory:usage:SpendSubtotal:1/type",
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
    }
    if (data.months !== undefined) {
      let data12 = data.months;
      if (Array.isArray(data12)) {
        const len0 = data12.length;
        for (let i0 = 0; i0 < len0; i0++) {
          if (
            !validate25(data12[i0], {
              instancePath: instancePath + "/months/" + i0,
              parentData: data12,
              parentDataProperty: i0,
              rootData,
              dynamicAnchors,
            })
          ) {
            vErrors = vErrors === null ? validate25.errors : vErrors.concat(validate25.errors);
            errors = vErrors.length;
          }
        }
      } else {
        const err47 = {
          instancePath: instancePath + "/months",
          schemaPath: "#/properties/months/type",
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
    if (data.limit !== undefined) {
      let data14 = data.limit;
      if (!(data14 && typeof data14 == "object" && !Array.isArray(data14)) && data14 !== null) {
        const err48 = {
          instancePath: instancePath + "/limit",
          schemaPath: "#/properties/limit/type",
          keyword: "type",
          params: { type: schema55.properties.limit.type },
          message: "must be object,null",
        };
        if (vErrors === null) {
          vErrors = [err48];
        } else {
          vErrors.push(err48);
        }
        errors++;
      }
      if (data14 && typeof data14 == "object" && !Array.isArray(data14)) {
        if (data14.unit === undefined) {
          const err49 = {
            instancePath: instancePath + "/limit",
            schemaPath: "#/properties/limit/required",
            keyword: "required",
            params: { missingProperty: "unit" },
            message: "must have required property '" + "unit" + "'",
          };
          if (vErrors === null) {
            vErrors = [err49];
          } else {
            vErrors.push(err49);
          }
          errors++;
        }
        if (data14.amount === undefined) {
          const err50 = {
            instancePath: instancePath + "/limit",
            schemaPath: "#/properties/limit/required",
            keyword: "required",
            params: { missingProperty: "amount" },
            message: "must have required property '" + "amount" + "'",
          };
          if (vErrors === null) {
            vErrors = [err50];
          } else {
            vErrors.push(err50);
          }
          errors++;
        }
        if (data14.hard === undefined) {
          const err51 = {
            instancePath: instancePath + "/limit",
            schemaPath: "#/properties/limit/required",
            keyword: "required",
            params: { missingProperty: "hard" },
            message: "must have required property '" + "hard" + "'",
          };
          if (vErrors === null) {
            vErrors = [err51];
          } else {
            vErrors.push(err51);
          }
          errors++;
        }
        for (const key2 in data14) {
          if (!(key2 === "unit" || key2 === "amount" || key2 === "hard")) {
            const err52 = {
              instancePath: instancePath + "/limit",
              schemaPath: "#/properties/limit/additionalProperties",
              keyword: "additionalProperties",
              params: { additionalProperty: key2 },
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
        if (data14.unit !== undefined) {
          let data15 = data14.unit;
          if (typeof data15 === "string") {
            if (!pattern49.test(data15)) {
              const err53 = {
                instancePath: instancePath + "/limit/unit",
                schemaPath: "#/properties/limit/properties/unit/pattern",
                keyword: "pattern",
                params: { pattern: "^[A-Za-z][A-Za-z0-9_]{0,63}$" },
                message: 'must match pattern "' + "^[A-Za-z][A-Za-z0-9_]{0,63}$" + '"',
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
              instancePath: instancePath + "/limit/unit",
              schemaPath: "#/properties/limit/properties/unit/type",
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
        if (data14.amount !== undefined) {
          let data16 = data14.amount;
          if (typeof data16 === "string") {
            if (!pattern50.test(data16)) {
              const err55 = {
                instancePath: instancePath + "/limit/amount",
                schemaPath: "#/properties/limit/properties/amount/pattern",
                keyword: "pattern",
                params: { pattern: "^[0-9]+(\\.[0-9]+)?$" },
                message: 'must match pattern "' + "^[0-9]+(\\.[0-9]+)?$" + '"',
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
              instancePath: instancePath + "/limit/amount",
              schemaPath: "#/properties/limit/properties/amount/type",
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
        if (data14.hard !== undefined) {
          if (typeof data14.hard !== "boolean") {
            const err57 = {
              instancePath: instancePath + "/limit/hard",
              schemaPath: "#/properties/limit/properties/hard/type",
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
      }
    }
    if (data.state !== undefined) {
      let data18 = data.state;
      if (typeof data18 === "string") {
        if (!pattern51.test(data18)) {
          const err58 = {
            instancePath: instancePath + "/state",
            schemaPath: "#/properties/state/pattern",
            keyword: "pattern",
            params: { pattern: "^[a-z][a-z0-9_]{0,63}$" },
            message: 'must match pattern "' + "^[a-z][a-z0-9_]{0,63}$" + '"',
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
          instancePath: instancePath + "/state",
          schemaPath: "#/properties/state/type",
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
    if (data.crossed !== undefined) {
      let data19 = data.crossed;
      if (Array.isArray(data19)) {
        const len1 = data19.length;
        for (let i1 = 0; i1 < len1; i1++) {
          let data20 = data19[i1];
          if (typeof data20 == "number" && isFinite(data20)) {
            if (data20 < 0 || isNaN(data20)) {
              const err60 = {
                instancePath: instancePath + "/crossed/" + i1,
                schemaPath: "#/properties/crossed/items/minimum",
                keyword: "minimum",
                params: { comparison: ">=", limit: 0 },
                message: "must be >= 0",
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
              instancePath: instancePath + "/crossed/" + i1,
              schemaPath: "#/properties/crossed/items/type",
              keyword: "type",
              params: { type: "number" },
              message: "must be number",
            };
            if (vErrors === null) {
              vErrors = [err61];
            } else {
              vErrors.push(err61);
            }
            errors++;
          }
        }
        let i2 = data19.length;
        let j0;
        if (i2 > 1) {
          const indices0 = {};
          for (; i2--; ) {
            let item0 = data19[i2];
            if (!(typeof item0 == "number" && isFinite(item0))) {
              continue;
            }
            if (typeof indices0[item0] == "number") {
              j0 = indices0[item0];
              const err62 = {
                instancePath: instancePath + "/crossed",
                schemaPath: "#/properties/crossed/uniqueItems",
                keyword: "uniqueItems",
                params: { i: i2, j: j0 },
                message: "must NOT have duplicate items (items ## " + j0 + " and " + i2 + " are identical)",
              };
              if (vErrors === null) {
                vErrors = [err62];
              } else {
                vErrors.push(err62);
              }
              errors++;
              break;
            }
            indices0[item0] = i2;
          }
        }
      } else {
        const err63 = {
          instancePath: instancePath + "/crossed",
          schemaPath: "#/properties/crossed/type",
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
  } else {
    const err64 = {
      instancePath,
      schemaPath: "#/type",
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
  validate28.errors = vErrors;
  return errors === 0;
}
validate28.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
function validate24(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:usage:ProjectSpend:1" */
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
    if (data.priceListDate === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "priceListDate" },
        message: "must have required property '" + "priceListDate" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.total === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "total" },
        message: "must have required property '" + "total" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.months === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "months" },
        message: "must have required property '" + "months" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.tickets === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "tickets" },
        message: "must have required property '" + "tickets" + "'",
      };
      if (vErrors === null) {
        vErrors = [err4];
      } else {
        vErrors.push(err4);
      }
      errors++;
    }
    if (data.unlinked === undefined) {
      const err5 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "unlinked" },
        message: "must have required property '" + "unlinked" + "'",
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
          key0 === "priceListDate" ||
          key0 === "total" ||
          key0 === "months" ||
          key0 === "omitted" ||
          key0 === "tickets" ||
          key0 === "unlinked"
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
    if (data.priceListDate !== undefined) {
      let data1 = data.priceListDate;
      if (typeof data1 === "string") {
        if (!pattern6.test(data1)) {
          const err9 = {
            instancePath: instancePath + "/priceListDate",
            schemaPath: "#/properties/priceListDate/pattern",
            keyword: "pattern",
            params: { pattern: "^[0-9]{4}-[0-9]{2}-[0-9]{2}$" },
            message: 'must match pattern "' + "^[0-9]{4}-[0-9]{2}-[0-9]{2}$" + '"',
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
          instancePath: instancePath + "/priceListDate",
          schemaPath: "#/properties/priceListDate/type",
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
    if (data.total !== undefined) {
      let data2 = data.total;
      if (data2 && typeof data2 == "object" && !Array.isArray(data2)) {
        if (data2.tokens === undefined) {
          const err11 = {
            instancePath: instancePath + "/total",
            schemaPath: "urn:factory:usage:SpendSubtotal:1/required",
            keyword: "required",
            params: { missingProperty: "tokens" },
            message: "must have required property '" + "tokens" + "'",
          };
          if (vErrors === null) {
            vErrors = [err11];
          } else {
            vErrors.push(err11);
          }
          errors++;
        }
        if (data2.pricedUsd === undefined) {
          const err12 = {
            instancePath: instancePath + "/total",
            schemaPath: "urn:factory:usage:SpendSubtotal:1/required",
            keyword: "required",
            params: { missingProperty: "pricedUsd" },
            message: "must have required property '" + "pricedUsd" + "'",
          };
          if (vErrors === null) {
            vErrors = [err12];
          } else {
            vErrors.push(err12);
          }
          errors++;
        }
        if (data2.atMost === undefined) {
          const err13 = {
            instancePath: instancePath + "/total",
            schemaPath: "urn:factory:usage:SpendSubtotal:1/required",
            keyword: "required",
            params: { missingProperty: "atMost" },
            message: "must have required property '" + "atMost" + "'",
          };
          if (vErrors === null) {
            vErrors = [err13];
          } else {
            vErrors.push(err13);
          }
          errors++;
        }
        if (data2.reports === undefined) {
          const err14 = {
            instancePath: instancePath + "/total",
            schemaPath: "urn:factory:usage:SpendSubtotal:1/required",
            keyword: "required",
            params: { missingProperty: "reports" },
            message: "must have required property '" + "reports" + "'",
          };
          if (vErrors === null) {
            vErrors = [err14];
          } else {
            vErrors.push(err14);
          }
          errors++;
        }
        if (data2.unpricedAttempts === undefined) {
          const err15 = {
            instancePath: instancePath + "/total",
            schemaPath: "urn:factory:usage:SpendSubtotal:1/required",
            keyword: "required",
            params: { missingProperty: "unpricedAttempts" },
            message: "must have required property '" + "unpricedAttempts" + "'",
          };
          if (vErrors === null) {
            vErrors = [err15];
          } else {
            vErrors.push(err15);
          }
          errors++;
        }
        if (data2.receiptDatedReports === undefined) {
          const err16 = {
            instancePath: instancePath + "/total",
            schemaPath: "urn:factory:usage:SpendSubtotal:1/required",
            keyword: "required",
            params: { missingProperty: "receiptDatedReports" },
            message: "must have required property '" + "receiptDatedReports" + "'",
          };
          if (vErrors === null) {
            vErrors = [err16];
          } else {
            vErrors.push(err16);
          }
          errors++;
        }
        if (data2.pendingAttempts === undefined) {
          const err17 = {
            instancePath: instancePath + "/total",
            schemaPath: "urn:factory:usage:SpendSubtotal:1/required",
            keyword: "required",
            params: { missingProperty: "pendingAttempts" },
            message: "must have required property '" + "pendingAttempts" + "'",
          };
          if (vErrors === null) {
            vErrors = [err17];
          } else {
            vErrors.push(err17);
          }
          errors++;
        }
        if (data2.missingAttempts === undefined) {
          const err18 = {
            instancePath: instancePath + "/total",
            schemaPath: "urn:factory:usage:SpendSubtotal:1/required",
            keyword: "required",
            params: { missingProperty: "missingAttempts" },
            message: "must have required property '" + "missingAttempts" + "'",
          };
          if (vErrors === null) {
            vErrors = [err18];
          } else {
            vErrors.push(err18);
          }
          errors++;
        }
        if (data2.legacyTurnsWithoutReports === undefined) {
          const err19 = {
            instancePath: instancePath + "/total",
            schemaPath: "urn:factory:usage:SpendSubtotal:1/required",
            keyword: "required",
            params: { missingProperty: "legacyTurnsWithoutReports" },
            message: "must have required property '" + "legacyTurnsWithoutReports" + "'",
          };
          if (vErrors === null) {
            vErrors = [err19];
          } else {
            vErrors.push(err19);
          }
          errors++;
        }
        for (const key1 in data2) {
          if (!func1.call(schema34.properties, key1)) {
            const err20 = {
              instancePath: instancePath + "/total",
              schemaPath: "urn:factory:usage:SpendSubtotal:1/additionalProperties",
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
        if (data2.tokens !== undefined) {
          let data3 = data2.tokens;
          if (typeof data3 !== "string" && data3 !== null) {
            const err21 = {
              instancePath: instancePath + "/total/tokens",
              schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/tokens/type",
              keyword: "type",
              params: { type: schema34.properties.tokens.type },
              message: "must be string,null",
            };
            if (vErrors === null) {
              vErrors = [err21];
            } else {
              vErrors.push(err21);
            }
            errors++;
          }
          if (typeof data3 === "string") {
            if (!pattern7.test(data3)) {
              const err22 = {
                instancePath: instancePath + "/total/tokens",
                schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/tokens/pattern",
                keyword: "pattern",
                params: { pattern: "^[0-9]+$" },
                message: 'must match pattern "' + "^[0-9]+$" + '"',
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
        if (data2.pricedUsd !== undefined) {
          let data4 = data2.pricedUsd;
          if (typeof data4 !== "string" && data4 !== null) {
            const err23 = {
              instancePath: instancePath + "/total/pricedUsd",
              schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/pricedUsd/type",
              keyword: "type",
              params: { type: schema34.properties.pricedUsd.type },
              message: "must be string,null",
            };
            if (vErrors === null) {
              vErrors = [err23];
            } else {
              vErrors.push(err23);
            }
            errors++;
          }
          if (typeof data4 === "string") {
            if (!pattern8.test(data4)) {
              const err24 = {
                instancePath: instancePath + "/total/pricedUsd",
                schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/pricedUsd/pattern",
                keyword: "pattern",
                params: { pattern: "^[0-9]+\\.[0-9]{2}$" },
                message: 'must match pattern "' + "^[0-9]+\\.[0-9]{2}$" + '"',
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
        if (data2.atMost !== undefined) {
          if (typeof data2.atMost !== "boolean") {
            const err25 = {
              instancePath: instancePath + "/total/atMost",
              schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/atMost/type",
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
        if (data2.reports !== undefined) {
          let data6 = data2.reports;
          if (!(typeof data6 == "number" && !(data6 % 1) && !isNaN(data6) && isFinite(data6))) {
            const err26 = {
              instancePath: instancePath + "/total/reports",
              schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/reports/type",
              keyword: "type",
              params: { type: "integer" },
              message: "must be integer",
            };
            if (vErrors === null) {
              vErrors = [err26];
            } else {
              vErrors.push(err26);
            }
            errors++;
          }
          if (typeof data6 == "number" && isFinite(data6)) {
            if (data6 > 9007199254740991 || isNaN(data6)) {
              const err27 = {
                instancePath: instancePath + "/total/reports",
                schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/reports/maximum",
                keyword: "maximum",
                params: { comparison: "<=", limit: 9007199254740991 },
                message: "must be <= 9007199254740991",
              };
              if (vErrors === null) {
                vErrors = [err27];
              } else {
                vErrors.push(err27);
              }
              errors++;
            }
            if (data6 < 0 || isNaN(data6)) {
              const err28 = {
                instancePath: instancePath + "/total/reports",
                schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/reports/minimum",
                keyword: "minimum",
                params: { comparison: ">=", limit: 0 },
                message: "must be >= 0",
              };
              if (vErrors === null) {
                vErrors = [err28];
              } else {
                vErrors.push(err28);
              }
              errors++;
            }
          }
        }
        if (data2.unpricedAttempts !== undefined) {
          let data7 = data2.unpricedAttempts;
          if (!(typeof data7 == "number" && !(data7 % 1) && !isNaN(data7) && isFinite(data7))) {
            const err29 = {
              instancePath: instancePath + "/total/unpricedAttempts",
              schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/unpricedAttempts/type",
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
          if (typeof data7 == "number" && isFinite(data7)) {
            if (data7 > 9007199254740991 || isNaN(data7)) {
              const err30 = {
                instancePath: instancePath + "/total/unpricedAttempts",
                schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/unpricedAttempts/maximum",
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
            if (data7 < 0 || isNaN(data7)) {
              const err31 = {
                instancePath: instancePath + "/total/unpricedAttempts",
                schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/unpricedAttempts/minimum",
                keyword: "minimum",
                params: { comparison: ">=", limit: 0 },
                message: "must be >= 0",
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
        if (data2.receiptDatedReports !== undefined) {
          let data8 = data2.receiptDatedReports;
          if (!(typeof data8 == "number" && !(data8 % 1) && !isNaN(data8) && isFinite(data8))) {
            const err32 = {
              instancePath: instancePath + "/total/receiptDatedReports",
              schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/receiptDatedReports/type",
              keyword: "type",
              params: { type: "integer" },
              message: "must be integer",
            };
            if (vErrors === null) {
              vErrors = [err32];
            } else {
              vErrors.push(err32);
            }
            errors++;
          }
          if (typeof data8 == "number" && isFinite(data8)) {
            if (data8 > 9007199254740991 || isNaN(data8)) {
              const err33 = {
                instancePath: instancePath + "/total/receiptDatedReports",
                schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/receiptDatedReports/maximum",
                keyword: "maximum",
                params: { comparison: "<=", limit: 9007199254740991 },
                message: "must be <= 9007199254740991",
              };
              if (vErrors === null) {
                vErrors = [err33];
              } else {
                vErrors.push(err33);
              }
              errors++;
            }
            if (data8 < 0 || isNaN(data8)) {
              const err34 = {
                instancePath: instancePath + "/total/receiptDatedReports",
                schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/receiptDatedReports/minimum",
                keyword: "minimum",
                params: { comparison: ">=", limit: 0 },
                message: "must be >= 0",
              };
              if (vErrors === null) {
                vErrors = [err34];
              } else {
                vErrors.push(err34);
              }
              errors++;
            }
          }
        }
        if (data2.pendingAttempts !== undefined) {
          let data9 = data2.pendingAttempts;
          if (!(typeof data9 == "number" && !(data9 % 1) && !isNaN(data9) && isFinite(data9))) {
            const err35 = {
              instancePath: instancePath + "/total/pendingAttempts",
              schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/pendingAttempts/type",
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
          if (typeof data9 == "number" && isFinite(data9)) {
            if (data9 > 9007199254740991 || isNaN(data9)) {
              const err36 = {
                instancePath: instancePath + "/total/pendingAttempts",
                schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/pendingAttempts/maximum",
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
            if (data9 < 0 || isNaN(data9)) {
              const err37 = {
                instancePath: instancePath + "/total/pendingAttempts",
                schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/pendingAttempts/minimum",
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
        if (data2.missingAttempts !== undefined) {
          let data10 = data2.missingAttempts;
          if (!(typeof data10 == "number" && !(data10 % 1) && !isNaN(data10) && isFinite(data10))) {
            const err38 = {
              instancePath: instancePath + "/total/missingAttempts",
              schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/missingAttempts/type",
              keyword: "type",
              params: { type: "integer" },
              message: "must be integer",
            };
            if (vErrors === null) {
              vErrors = [err38];
            } else {
              vErrors.push(err38);
            }
            errors++;
          }
          if (typeof data10 == "number" && isFinite(data10)) {
            if (data10 > 9007199254740991 || isNaN(data10)) {
              const err39 = {
                instancePath: instancePath + "/total/missingAttempts",
                schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/missingAttempts/maximum",
                keyword: "maximum",
                params: { comparison: "<=", limit: 9007199254740991 },
                message: "must be <= 9007199254740991",
              };
              if (vErrors === null) {
                vErrors = [err39];
              } else {
                vErrors.push(err39);
              }
              errors++;
            }
            if (data10 < 0 || isNaN(data10)) {
              const err40 = {
                instancePath: instancePath + "/total/missingAttempts",
                schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/missingAttempts/minimum",
                keyword: "minimum",
                params: { comparison: ">=", limit: 0 },
                message: "must be >= 0",
              };
              if (vErrors === null) {
                vErrors = [err40];
              } else {
                vErrors.push(err40);
              }
              errors++;
            }
          }
        }
        if (data2.legacyTurnsWithoutReports !== undefined) {
          let data11 = data2.legacyTurnsWithoutReports;
          if (!(typeof data11 == "number" && !(data11 % 1) && !isNaN(data11) && isFinite(data11))) {
            const err41 = {
              instancePath: instancePath + "/total/legacyTurnsWithoutReports",
              schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/legacyTurnsWithoutReports/type",
              keyword: "type",
              params: { type: "integer" },
              message: "must be integer",
            };
            if (vErrors === null) {
              vErrors = [err41];
            } else {
              vErrors.push(err41);
            }
            errors++;
          }
          if (typeof data11 == "number" && isFinite(data11)) {
            if (data11 > 9007199254740991 || isNaN(data11)) {
              const err42 = {
                instancePath: instancePath + "/total/legacyTurnsWithoutReports",
                schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/legacyTurnsWithoutReports/maximum",
                keyword: "maximum",
                params: { comparison: "<=", limit: 9007199254740991 },
                message: "must be <= 9007199254740991",
              };
              if (vErrors === null) {
                vErrors = [err42];
              } else {
                vErrors.push(err42);
              }
              errors++;
            }
            if (data11 < 0 || isNaN(data11)) {
              const err43 = {
                instancePath: instancePath + "/total/legacyTurnsWithoutReports",
                schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/legacyTurnsWithoutReports/minimum",
                keyword: "minimum",
                params: { comparison: ">=", limit: 0 },
                message: "must be >= 0",
              };
              if (vErrors === null) {
                vErrors = [err43];
              } else {
                vErrors.push(err43);
              }
              errors++;
            }
          }
        }
      } else {
        const err44 = {
          instancePath: instancePath + "/total",
          schemaPath: "urn:factory:usage:SpendSubtotal:1/type",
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
    if (data.months !== undefined) {
      let data12 = data.months;
      if (Array.isArray(data12)) {
        const len0 = data12.length;
        for (let i0 = 0; i0 < len0; i0++) {
          if (
            !validate25(data12[i0], {
              instancePath: instancePath + "/months/" + i0,
              parentData: data12,
              parentDataProperty: i0,
              rootData,
              dynamicAnchors,
            })
          ) {
            vErrors = vErrors === null ? validate25.errors : vErrors.concat(validate25.errors);
            errors = vErrors.length;
          }
        }
      } else {
        const err45 = {
          instancePath: instancePath + "/months",
          schemaPath: "#/properties/months/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err45];
        } else {
          vErrors.push(err45);
        }
        errors++;
      }
    }
    if (data.omitted !== undefined) {
      let data14 = data.omitted;
      if (!(typeof data14 == "number" && !(data14 % 1) && !isNaN(data14) && isFinite(data14))) {
        const err46 = {
          instancePath: instancePath + "/omitted",
          schemaPath: "#/properties/omitted/type",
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
      if (typeof data14 == "number" && isFinite(data14)) {
        if (data14 > 9007199254740991 || isNaN(data14)) {
          const err47 = {
            instancePath: instancePath + "/omitted",
            schemaPath: "#/properties/omitted/maximum",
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
        if (data14 < 0 || isNaN(data14)) {
          const err48 = {
            instancePath: instancePath + "/omitted",
            schemaPath: "#/properties/omitted/minimum",
            keyword: "minimum",
            params: { comparison: ">=", limit: 0 },
            message: "must be >= 0",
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
    if (data.tickets !== undefined) {
      let data15 = data.tickets;
      if (Array.isArray(data15)) {
        if (data15.length > 500) {
          const err49 = {
            instancePath: instancePath + "/tickets",
            schemaPath: "#/properties/tickets/maxItems",
            keyword: "maxItems",
            params: { limit: 500 },
            message: "must NOT have more than 500 items",
          };
          if (vErrors === null) {
            vErrors = [err49];
          } else {
            vErrors.push(err49);
          }
          errors++;
        }
        const len1 = data15.length;
        for (let i1 = 0; i1 < len1; i1++) {
          let data16 = data15[i1];
          if (data16 && typeof data16 == "object" && !Array.isArray(data16)) {
            if (data16.connectorId === undefined) {
              const err50 = {
                instancePath: instancePath + "/tickets/" + i1,
                schemaPath: "#/properties/tickets/items/required",
                keyword: "required",
                params: { missingProperty: "connectorId" },
                message: "must have required property '" + "connectorId" + "'",
              };
              if (vErrors === null) {
                vErrors = [err50];
              } else {
                vErrors.push(err50);
              }
              errors++;
            }
            if (data16.sourceObjectId === undefined) {
              const err51 = {
                instancePath: instancePath + "/tickets/" + i1,
                schemaPath: "#/properties/tickets/items/required",
                keyword: "required",
                params: { missingProperty: "sourceObjectId" },
                message: "must have required property '" + "sourceObjectId" + "'",
              };
              if (vErrors === null) {
                vErrors = [err51];
              } else {
                vErrors.push(err51);
              }
              errors++;
            }
            if (data16.ticketIdentifier === undefined) {
              const err52 = {
                instancePath: instancePath + "/tickets/" + i1,
                schemaPath: "#/properties/tickets/items/required",
                keyword: "required",
                params: { missingProperty: "ticketIdentifier" },
                message: "must have required property '" + "ticketIdentifier" + "'",
              };
              if (vErrors === null) {
                vErrors = [err52];
              } else {
                vErrors.push(err52);
              }
              errors++;
            }
            if (data16.total === undefined) {
              const err53 = {
                instancePath: instancePath + "/tickets/" + i1,
                schemaPath: "#/properties/tickets/items/required",
                keyword: "required",
                params: { missingProperty: "total" },
                message: "must have required property '" + "total" + "'",
              };
              if (vErrors === null) {
                vErrors = [err53];
              } else {
                vErrors.push(err53);
              }
              errors++;
            }
            if (data16.months === undefined) {
              const err54 = {
                instancePath: instancePath + "/tickets/" + i1,
                schemaPath: "#/properties/tickets/items/required",
                keyword: "required",
                params: { missingProperty: "months" },
                message: "must have required property '" + "months" + "'",
              };
              if (vErrors === null) {
                vErrors = [err54];
              } else {
                vErrors.push(err54);
              }
              errors++;
            }
            if (data16.starts === undefined) {
              const err55 = {
                instancePath: instancePath + "/tickets/" + i1,
                schemaPath: "#/properties/tickets/items/required",
                keyword: "required",
                params: { missingProperty: "starts" },
                message: "must have required property '" + "starts" + "'",
              };
              if (vErrors === null) {
                vErrors = [err55];
              } else {
                vErrors.push(err55);
              }
              errors++;
            }
            for (const key2 in data16) {
              if (
                !(
                  key2 === "connectorId" ||
                  key2 === "sourceObjectId" ||
                  key2 === "ticketIdentifier" ||
                  key2 === "total" ||
                  key2 === "months" ||
                  key2 === "starts"
                )
              ) {
                const err56 = {
                  instancePath: instancePath + "/tickets/" + i1,
                  schemaPath: "#/properties/tickets/items/additionalProperties",
                  keyword: "additionalProperties",
                  params: { additionalProperty: key2 },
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
            if (data16.connectorId !== undefined) {
              let data17 = data16.connectorId;
              if (typeof data17 === "string") {
                if (!pattern4.test(data17)) {
                  const err57 = {
                    instancePath: instancePath + "/tickets/" + i1 + "/connectorId",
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
                  instancePath: instancePath + "/tickets/" + i1 + "/connectorId",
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
            if (data16.sourceObjectId !== undefined) {
              let data18 = data16.sourceObjectId;
              if (typeof data18 === "string") {
                if (!pattern4.test(data18)) {
                  const err59 = {
                    instancePath: instancePath + "/tickets/" + i1 + "/sourceObjectId",
                    schemaPath: "urn:factory:common:Id:1/pattern",
                    keyword: "pattern",
                    params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                    message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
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
                  instancePath: instancePath + "/tickets/" + i1 + "/sourceObjectId",
                  schemaPath: "urn:factory:common:Id:1/type",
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
            if (data16.ticketIdentifier !== undefined) {
              let data19 = data16.ticketIdentifier;
              if (typeof data19 === "string") {
                if (!pattern4.test(data19)) {
                  const err61 = {
                    instancePath: instancePath + "/tickets/" + i1 + "/ticketIdentifier",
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
                  instancePath: instancePath + "/tickets/" + i1 + "/ticketIdentifier",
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
            if (data16.total !== undefined) {
              let data20 = data16.total;
              if (data20 && typeof data20 == "object" && !Array.isArray(data20)) {
                if (data20.tokens === undefined) {
                  const err63 = {
                    instancePath: instancePath + "/tickets/" + i1 + "/total",
                    schemaPath: "urn:factory:usage:SpendSubtotal:1/required",
                    keyword: "required",
                    params: { missingProperty: "tokens" },
                    message: "must have required property '" + "tokens" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err63];
                  } else {
                    vErrors.push(err63);
                  }
                  errors++;
                }
                if (data20.pricedUsd === undefined) {
                  const err64 = {
                    instancePath: instancePath + "/tickets/" + i1 + "/total",
                    schemaPath: "urn:factory:usage:SpendSubtotal:1/required",
                    keyword: "required",
                    params: { missingProperty: "pricedUsd" },
                    message: "must have required property '" + "pricedUsd" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err64];
                  } else {
                    vErrors.push(err64);
                  }
                  errors++;
                }
                if (data20.atMost === undefined) {
                  const err65 = {
                    instancePath: instancePath + "/tickets/" + i1 + "/total",
                    schemaPath: "urn:factory:usage:SpendSubtotal:1/required",
                    keyword: "required",
                    params: { missingProperty: "atMost" },
                    message: "must have required property '" + "atMost" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err65];
                  } else {
                    vErrors.push(err65);
                  }
                  errors++;
                }
                if (data20.reports === undefined) {
                  const err66 = {
                    instancePath: instancePath + "/tickets/" + i1 + "/total",
                    schemaPath: "urn:factory:usage:SpendSubtotal:1/required",
                    keyword: "required",
                    params: { missingProperty: "reports" },
                    message: "must have required property '" + "reports" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err66];
                  } else {
                    vErrors.push(err66);
                  }
                  errors++;
                }
                if (data20.unpricedAttempts === undefined) {
                  const err67 = {
                    instancePath: instancePath + "/tickets/" + i1 + "/total",
                    schemaPath: "urn:factory:usage:SpendSubtotal:1/required",
                    keyword: "required",
                    params: { missingProperty: "unpricedAttempts" },
                    message: "must have required property '" + "unpricedAttempts" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err67];
                  } else {
                    vErrors.push(err67);
                  }
                  errors++;
                }
                if (data20.receiptDatedReports === undefined) {
                  const err68 = {
                    instancePath: instancePath + "/tickets/" + i1 + "/total",
                    schemaPath: "urn:factory:usage:SpendSubtotal:1/required",
                    keyword: "required",
                    params: { missingProperty: "receiptDatedReports" },
                    message: "must have required property '" + "receiptDatedReports" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err68];
                  } else {
                    vErrors.push(err68);
                  }
                  errors++;
                }
                if (data20.pendingAttempts === undefined) {
                  const err69 = {
                    instancePath: instancePath + "/tickets/" + i1 + "/total",
                    schemaPath: "urn:factory:usage:SpendSubtotal:1/required",
                    keyword: "required",
                    params: { missingProperty: "pendingAttempts" },
                    message: "must have required property '" + "pendingAttempts" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err69];
                  } else {
                    vErrors.push(err69);
                  }
                  errors++;
                }
                if (data20.missingAttempts === undefined) {
                  const err70 = {
                    instancePath: instancePath + "/tickets/" + i1 + "/total",
                    schemaPath: "urn:factory:usage:SpendSubtotal:1/required",
                    keyword: "required",
                    params: { missingProperty: "missingAttempts" },
                    message: "must have required property '" + "missingAttempts" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err70];
                  } else {
                    vErrors.push(err70);
                  }
                  errors++;
                }
                if (data20.legacyTurnsWithoutReports === undefined) {
                  const err71 = {
                    instancePath: instancePath + "/tickets/" + i1 + "/total",
                    schemaPath: "urn:factory:usage:SpendSubtotal:1/required",
                    keyword: "required",
                    params: { missingProperty: "legacyTurnsWithoutReports" },
                    message: "must have required property '" + "legacyTurnsWithoutReports" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err71];
                  } else {
                    vErrors.push(err71);
                  }
                  errors++;
                }
                for (const key3 in data20) {
                  if (!func1.call(schema34.properties, key3)) {
                    const err72 = {
                      instancePath: instancePath + "/tickets/" + i1 + "/total",
                      schemaPath: "urn:factory:usage:SpendSubtotal:1/additionalProperties",
                      keyword: "additionalProperties",
                      params: { additionalProperty: key3 },
                      message: "must NOT have additional properties",
                    };
                    if (vErrors === null) {
                      vErrors = [err72];
                    } else {
                      vErrors.push(err72);
                    }
                    errors++;
                  }
                }
                if (data20.tokens !== undefined) {
                  let data21 = data20.tokens;
                  if (typeof data21 !== "string" && data21 !== null) {
                    const err73 = {
                      instancePath: instancePath + "/tickets/" + i1 + "/total/tokens",
                      schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/tokens/type",
                      keyword: "type",
                      params: { type: schema34.properties.tokens.type },
                      message: "must be string,null",
                    };
                    if (vErrors === null) {
                      vErrors = [err73];
                    } else {
                      vErrors.push(err73);
                    }
                    errors++;
                  }
                  if (typeof data21 === "string") {
                    if (!pattern7.test(data21)) {
                      const err74 = {
                        instancePath: instancePath + "/tickets/" + i1 + "/total/tokens",
                        schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/tokens/pattern",
                        keyword: "pattern",
                        params: { pattern: "^[0-9]+$" },
                        message: 'must match pattern "' + "^[0-9]+$" + '"',
                      };
                      if (vErrors === null) {
                        vErrors = [err74];
                      } else {
                        vErrors.push(err74);
                      }
                      errors++;
                    }
                  }
                }
                if (data20.pricedUsd !== undefined) {
                  let data22 = data20.pricedUsd;
                  if (typeof data22 !== "string" && data22 !== null) {
                    const err75 = {
                      instancePath: instancePath + "/tickets/" + i1 + "/total/pricedUsd",
                      schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/pricedUsd/type",
                      keyword: "type",
                      params: { type: schema34.properties.pricedUsd.type },
                      message: "must be string,null",
                    };
                    if (vErrors === null) {
                      vErrors = [err75];
                    } else {
                      vErrors.push(err75);
                    }
                    errors++;
                  }
                  if (typeof data22 === "string") {
                    if (!pattern8.test(data22)) {
                      const err76 = {
                        instancePath: instancePath + "/tickets/" + i1 + "/total/pricedUsd",
                        schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/pricedUsd/pattern",
                        keyword: "pattern",
                        params: { pattern: "^[0-9]+\\.[0-9]{2}$" },
                        message: 'must match pattern "' + "^[0-9]+\\.[0-9]{2}$" + '"',
                      };
                      if (vErrors === null) {
                        vErrors = [err76];
                      } else {
                        vErrors.push(err76);
                      }
                      errors++;
                    }
                  }
                }
                if (data20.atMost !== undefined) {
                  if (typeof data20.atMost !== "boolean") {
                    const err77 = {
                      instancePath: instancePath + "/tickets/" + i1 + "/total/atMost",
                      schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/atMost/type",
                      keyword: "type",
                      params: { type: "boolean" },
                      message: "must be boolean",
                    };
                    if (vErrors === null) {
                      vErrors = [err77];
                    } else {
                      vErrors.push(err77);
                    }
                    errors++;
                  }
                }
                if (data20.reports !== undefined) {
                  let data24 = data20.reports;
                  if (!(typeof data24 == "number" && !(data24 % 1) && !isNaN(data24) && isFinite(data24))) {
                    const err78 = {
                      instancePath: instancePath + "/tickets/" + i1 + "/total/reports",
                      schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/reports/type",
                      keyword: "type",
                      params: { type: "integer" },
                      message: "must be integer",
                    };
                    if (vErrors === null) {
                      vErrors = [err78];
                    } else {
                      vErrors.push(err78);
                    }
                    errors++;
                  }
                  if (typeof data24 == "number" && isFinite(data24)) {
                    if (data24 > 9007199254740991 || isNaN(data24)) {
                      const err79 = {
                        instancePath: instancePath + "/tickets/" + i1 + "/total/reports",
                        schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/reports/maximum",
                        keyword: "maximum",
                        params: { comparison: "<=", limit: 9007199254740991 },
                        message: "must be <= 9007199254740991",
                      };
                      if (vErrors === null) {
                        vErrors = [err79];
                      } else {
                        vErrors.push(err79);
                      }
                      errors++;
                    }
                    if (data24 < 0 || isNaN(data24)) {
                      const err80 = {
                        instancePath: instancePath + "/tickets/" + i1 + "/total/reports",
                        schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/reports/minimum",
                        keyword: "minimum",
                        params: { comparison: ">=", limit: 0 },
                        message: "must be >= 0",
                      };
                      if (vErrors === null) {
                        vErrors = [err80];
                      } else {
                        vErrors.push(err80);
                      }
                      errors++;
                    }
                  }
                }
                if (data20.unpricedAttempts !== undefined) {
                  let data25 = data20.unpricedAttempts;
                  if (!(typeof data25 == "number" && !(data25 % 1) && !isNaN(data25) && isFinite(data25))) {
                    const err81 = {
                      instancePath: instancePath + "/tickets/" + i1 + "/total/unpricedAttempts",
                      schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/unpricedAttempts/type",
                      keyword: "type",
                      params: { type: "integer" },
                      message: "must be integer",
                    };
                    if (vErrors === null) {
                      vErrors = [err81];
                    } else {
                      vErrors.push(err81);
                    }
                    errors++;
                  }
                  if (typeof data25 == "number" && isFinite(data25)) {
                    if (data25 > 9007199254740991 || isNaN(data25)) {
                      const err82 = {
                        instancePath: instancePath + "/tickets/" + i1 + "/total/unpricedAttempts",
                        schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/unpricedAttempts/maximum",
                        keyword: "maximum",
                        params: { comparison: "<=", limit: 9007199254740991 },
                        message: "must be <= 9007199254740991",
                      };
                      if (vErrors === null) {
                        vErrors = [err82];
                      } else {
                        vErrors.push(err82);
                      }
                      errors++;
                    }
                    if (data25 < 0 || isNaN(data25)) {
                      const err83 = {
                        instancePath: instancePath + "/tickets/" + i1 + "/total/unpricedAttempts",
                        schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/unpricedAttempts/minimum",
                        keyword: "minimum",
                        params: { comparison: ">=", limit: 0 },
                        message: "must be >= 0",
                      };
                      if (vErrors === null) {
                        vErrors = [err83];
                      } else {
                        vErrors.push(err83);
                      }
                      errors++;
                    }
                  }
                }
                if (data20.receiptDatedReports !== undefined) {
                  let data26 = data20.receiptDatedReports;
                  if (!(typeof data26 == "number" && !(data26 % 1) && !isNaN(data26) && isFinite(data26))) {
                    const err84 = {
                      instancePath: instancePath + "/tickets/" + i1 + "/total/receiptDatedReports",
                      schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/receiptDatedReports/type",
                      keyword: "type",
                      params: { type: "integer" },
                      message: "must be integer",
                    };
                    if (vErrors === null) {
                      vErrors = [err84];
                    } else {
                      vErrors.push(err84);
                    }
                    errors++;
                  }
                  if (typeof data26 == "number" && isFinite(data26)) {
                    if (data26 > 9007199254740991 || isNaN(data26)) {
                      const err85 = {
                        instancePath: instancePath + "/tickets/" + i1 + "/total/receiptDatedReports",
                        schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/receiptDatedReports/maximum",
                        keyword: "maximum",
                        params: { comparison: "<=", limit: 9007199254740991 },
                        message: "must be <= 9007199254740991",
                      };
                      if (vErrors === null) {
                        vErrors = [err85];
                      } else {
                        vErrors.push(err85);
                      }
                      errors++;
                    }
                    if (data26 < 0 || isNaN(data26)) {
                      const err86 = {
                        instancePath: instancePath + "/tickets/" + i1 + "/total/receiptDatedReports",
                        schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/receiptDatedReports/minimum",
                        keyword: "minimum",
                        params: { comparison: ">=", limit: 0 },
                        message: "must be >= 0",
                      };
                      if (vErrors === null) {
                        vErrors = [err86];
                      } else {
                        vErrors.push(err86);
                      }
                      errors++;
                    }
                  }
                }
                if (data20.pendingAttempts !== undefined) {
                  let data27 = data20.pendingAttempts;
                  if (!(typeof data27 == "number" && !(data27 % 1) && !isNaN(data27) && isFinite(data27))) {
                    const err87 = {
                      instancePath: instancePath + "/tickets/" + i1 + "/total/pendingAttempts",
                      schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/pendingAttempts/type",
                      keyword: "type",
                      params: { type: "integer" },
                      message: "must be integer",
                    };
                    if (vErrors === null) {
                      vErrors = [err87];
                    } else {
                      vErrors.push(err87);
                    }
                    errors++;
                  }
                  if (typeof data27 == "number" && isFinite(data27)) {
                    if (data27 > 9007199254740991 || isNaN(data27)) {
                      const err88 = {
                        instancePath: instancePath + "/tickets/" + i1 + "/total/pendingAttempts",
                        schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/pendingAttempts/maximum",
                        keyword: "maximum",
                        params: { comparison: "<=", limit: 9007199254740991 },
                        message: "must be <= 9007199254740991",
                      };
                      if (vErrors === null) {
                        vErrors = [err88];
                      } else {
                        vErrors.push(err88);
                      }
                      errors++;
                    }
                    if (data27 < 0 || isNaN(data27)) {
                      const err89 = {
                        instancePath: instancePath + "/tickets/" + i1 + "/total/pendingAttempts",
                        schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/pendingAttempts/minimum",
                        keyword: "minimum",
                        params: { comparison: ">=", limit: 0 },
                        message: "must be >= 0",
                      };
                      if (vErrors === null) {
                        vErrors = [err89];
                      } else {
                        vErrors.push(err89);
                      }
                      errors++;
                    }
                  }
                }
                if (data20.missingAttempts !== undefined) {
                  let data28 = data20.missingAttempts;
                  if (!(typeof data28 == "number" && !(data28 % 1) && !isNaN(data28) && isFinite(data28))) {
                    const err90 = {
                      instancePath: instancePath + "/tickets/" + i1 + "/total/missingAttempts",
                      schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/missingAttempts/type",
                      keyword: "type",
                      params: { type: "integer" },
                      message: "must be integer",
                    };
                    if (vErrors === null) {
                      vErrors = [err90];
                    } else {
                      vErrors.push(err90);
                    }
                    errors++;
                  }
                  if (typeof data28 == "number" && isFinite(data28)) {
                    if (data28 > 9007199254740991 || isNaN(data28)) {
                      const err91 = {
                        instancePath: instancePath + "/tickets/" + i1 + "/total/missingAttempts",
                        schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/missingAttempts/maximum",
                        keyword: "maximum",
                        params: { comparison: "<=", limit: 9007199254740991 },
                        message: "must be <= 9007199254740991",
                      };
                      if (vErrors === null) {
                        vErrors = [err91];
                      } else {
                        vErrors.push(err91);
                      }
                      errors++;
                    }
                    if (data28 < 0 || isNaN(data28)) {
                      const err92 = {
                        instancePath: instancePath + "/tickets/" + i1 + "/total/missingAttempts",
                        schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/missingAttempts/minimum",
                        keyword: "minimum",
                        params: { comparison: ">=", limit: 0 },
                        message: "must be >= 0",
                      };
                      if (vErrors === null) {
                        vErrors = [err92];
                      } else {
                        vErrors.push(err92);
                      }
                      errors++;
                    }
                  }
                }
                if (data20.legacyTurnsWithoutReports !== undefined) {
                  let data29 = data20.legacyTurnsWithoutReports;
                  if (!(typeof data29 == "number" && !(data29 % 1) && !isNaN(data29) && isFinite(data29))) {
                    const err93 = {
                      instancePath: instancePath + "/tickets/" + i1 + "/total/legacyTurnsWithoutReports",
                      schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/legacyTurnsWithoutReports/type",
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
                  if (typeof data29 == "number" && isFinite(data29)) {
                    if (data29 > 9007199254740991 || isNaN(data29)) {
                      const err94 = {
                        instancePath: instancePath + "/tickets/" + i1 + "/total/legacyTurnsWithoutReports",
                        schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/legacyTurnsWithoutReports/maximum",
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
                    if (data29 < 0 || isNaN(data29)) {
                      const err95 = {
                        instancePath: instancePath + "/tickets/" + i1 + "/total/legacyTurnsWithoutReports",
                        schemaPath: "urn:factory:usage:SpendSubtotal:1/properties/legacyTurnsWithoutReports/minimum",
                        keyword: "minimum",
                        params: { comparison: ">=", limit: 0 },
                        message: "must be >= 0",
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
              } else {
                const err96 = {
                  instancePath: instancePath + "/tickets/" + i1 + "/total",
                  schemaPath: "urn:factory:usage:SpendSubtotal:1/type",
                  keyword: "type",
                  params: { type: "object" },
                  message: "must be object",
                };
                if (vErrors === null) {
                  vErrors = [err96];
                } else {
                  vErrors.push(err96);
                }
                errors++;
              }
            }
            if (data16.months !== undefined) {
              let data30 = data16.months;
              if (Array.isArray(data30)) {
                const len2 = data30.length;
                for (let i2 = 0; i2 < len2; i2++) {
                  if (
                    !validate25(data30[i2], {
                      instancePath: instancePath + "/tickets/" + i1 + "/months/" + i2,
                      parentData: data30,
                      parentDataProperty: i2,
                      rootData,
                      dynamicAnchors,
                    })
                  ) {
                    vErrors = vErrors === null ? validate25.errors : vErrors.concat(validate25.errors);
                    errors = vErrors.length;
                  }
                }
              } else {
                const err97 = {
                  instancePath: instancePath + "/tickets/" + i1 + "/months",
                  schemaPath: "#/properties/tickets/items/properties/months/type",
                  keyword: "type",
                  params: { type: "array" },
                  message: "must be array",
                };
                if (vErrors === null) {
                  vErrors = [err97];
                } else {
                  vErrors.push(err97);
                }
                errors++;
              }
            }
            if (data16.starts !== undefined) {
              let data32 = data16.starts;
              if (Array.isArray(data32)) {
                if (data32.length < 1) {
                  const err98 = {
                    instancePath: instancePath + "/tickets/" + i1 + "/starts",
                    schemaPath: "#/properties/tickets/items/properties/starts/minItems",
                    keyword: "minItems",
                    params: { limit: 1 },
                    message: "must NOT have fewer than 1 items",
                  };
                  if (vErrors === null) {
                    vErrors = [err98];
                  } else {
                    vErrors.push(err98);
                  }
                  errors++;
                }
                const len3 = data32.length;
                for (let i3 = 0; i3 < len3; i3++) {
                  if (
                    !validate28(data32[i3], {
                      instancePath: instancePath + "/tickets/" + i1 + "/starts/" + i3,
                      parentData: data32,
                      parentDataProperty: i3,
                      rootData,
                      dynamicAnchors,
                    })
                  ) {
                    vErrors = vErrors === null ? validate28.errors : vErrors.concat(validate28.errors);
                    errors = vErrors.length;
                  }
                }
              } else {
                const err99 = {
                  instancePath: instancePath + "/tickets/" + i1 + "/starts",
                  schemaPath: "#/properties/tickets/items/properties/starts/type",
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
          } else {
            const err100 = {
              instancePath: instancePath + "/tickets/" + i1,
              schemaPath: "#/properties/tickets/items/type",
              keyword: "type",
              params: { type: "object" },
              message: "must be object",
            };
            if (vErrors === null) {
              vErrors = [err100];
            } else {
              vErrors.push(err100);
            }
            errors++;
          }
        }
      } else {
        const err101 = {
          instancePath: instancePath + "/tickets",
          schemaPath: "#/properties/tickets/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err101];
        } else {
          vErrors.push(err101);
        }
        errors++;
      }
    }
    if (data.unlinked !== undefined) {
      let data34 = data.unlinked;
      if (Array.isArray(data34)) {
        if (data34.length > 500) {
          const err102 = {
            instancePath: instancePath + "/unlinked",
            schemaPath: "#/properties/unlinked/maxItems",
            keyword: "maxItems",
            params: { limit: 500 },
            message: "must NOT have more than 500 items",
          };
          if (vErrors === null) {
            vErrors = [err102];
          } else {
            vErrors.push(err102);
          }
          errors++;
        }
        const len4 = data34.length;
        for (let i4 = 0; i4 < len4; i4++) {
          if (
            !validate28(data34[i4], {
              instancePath: instancePath + "/unlinked/" + i4,
              parentData: data34,
              parentDataProperty: i4,
              rootData,
              dynamicAnchors,
            })
          ) {
            vErrors = vErrors === null ? validate28.errors : vErrors.concat(validate28.errors);
            errors = vErrors.length;
          }
        }
      } else {
        const err103 = {
          instancePath: instancePath + "/unlinked",
          schemaPath: "#/properties/unlinked/type",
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
  } else {
    const err104 = {
      instancePath,
      schemaPath: "#/type",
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
  validate24.errors = vErrors;
  return errors === 0;
}
validate24.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateQuotaObservation = validate32;
const schema58 = {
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
const schema60 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:Instant:1",
  title: "Instant",
  description:
    "A UTC instant in its one spelling, exactly what Date.prototype.toISOString produces. The wire form is this string, not the kernel Instant (epoch milliseconds).",
  type: "string",
  format: "date-time",
  pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$",
};
const pattern52 = new RegExp("^[a-z][a-z0-9_-]{0,63}$", "u");
const schema61 = {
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
const pattern55 = new RegExp("^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$", "u");
function validate33(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:usage:QuotaWindow:1" */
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
        if (!pattern55.test(data0)) {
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
          params: { allowedValues: schema61.properties.unit.enum },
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
        if (!pattern11.test(data3)) {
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
  validate33.errors = vErrors;
  return errors === 0;
}
validate33.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
function validate32(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:usage:QuotaObservation:1" */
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
              if (!pattern52.test(data1)) {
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
              if (!pattern11.test(data3)) {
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
                params: { allowedValues: schema58.oneOf[0].properties.origin.enum },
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
                  !validate33(data5[i0], {
                    instancePath: instancePath + "/windows/" + i0,
                    parentData: data5,
                    parentDataProperty: i0,
                    rootData,
                    dynamicAnchors,
                  })
                ) {
                  vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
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
                params: { allowedValues: schema44.enum },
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
              if (!pattern52.test(data10)) {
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
              if (!pattern11.test(data12)) {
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
  validate32.errors = vErrors;
  evaluated0.props = props0;
  return errors === 0;
}
validate32.evaluated = { dynamicProps: true, dynamicItems: false };
export const validateQuotaQuery = validate35;
const schema67 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:usage:QuotaQuery:1",
  title: "QuotaQuery",
  $comment:
    "lifecycle: draft. The design names this shape without fields; the owning feature sets the final fields before it moves to published.",
  description:
    "The input of usage.quotaState.v1: the current quota state of one provider account. The activity reads the clock itself.",
  type: "object",
  additionalProperties: false,
  required: ["provider", "providerAccountRef"],
  properties: {
    provider: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
    providerAccountRef: { $ref: "urn:factory:common:Id:1" },
  },
};
function validate35(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:usage:QuotaQuery:1" */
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
    if (data.provider === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "provider" },
        message: "must have required property '" + "provider" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.providerAccountRef === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "providerAccountRef" },
        message: "must have required property '" + "providerAccountRef" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "provider" || key0 === "providerAccountRef")) {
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
    if (data.provider !== undefined) {
      let data0 = data.provider;
      if (typeof data0 === "string") {
        if (!pattern52.test(data0)) {
          const err3 = {
            instancePath: instancePath + "/provider",
            schemaPath: "#/properties/provider/pattern",
            keyword: "pattern",
            params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
            message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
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
          instancePath: instancePath + "/provider",
          schemaPath: "#/properties/provider/type",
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
    if (data.providerAccountRef !== undefined) {
      let data1 = data.providerAccountRef;
      if (typeof data1 === "string") {
        if (!pattern4.test(data1)) {
          const err5 = {
            instancePath: instancePath + "/providerAccountRef",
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
          instancePath: instancePath + "/providerAccountRef",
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
  validate35.errors = vErrors;
  return errors === 0;
}
validate35.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateQuotaState = validate36;
const schema69 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:usage:QuotaState:1",
  title: "QuotaState",
  description:
    "The observed availability of one provider account, shared by every machine that uses it; accounting is its only writer and scheduling reads it. revision orders accepted observations, so an older or duplicate one never replaces a newer one. A window's remaining can be unknown (absent); limitReached is required on every window, so an observed limit survives a missing remaining. Each window kind appears once (rule keys-distinct), and remaining is stated only in a known unit, at most 100 when a percent (rule quota-window).",
  type: "object",
  additionalProperties: false,
  required: [
    "schemaVersion",
    "provider",
    "providerAccountRef",
    "revision",
    "windows",
    "observedAt",
    "freshness",
    "measurementQuality",
    "availability",
    "reservation",
    "evidenceRef",
  ],
  properties: {
    schemaVersion: { type: "integer", minimum: 1, maximum: 9007199254740991 },
    provider: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
    providerAccountRef: { $ref: "urn:factory:common:Id:1" },
    revision: { type: "integer", minimum: 0, maximum: 9007199254740991 },
    windows: { type: "array", items: { $ref: "urn:factory:usage:QuotaWindow:1" } },
    observedAt: { $ref: "urn:factory:common:Instant:1" },
    freshness: { type: "string", enum: ["fresh", "stale", "unknown"] },
    measurementQuality: { $ref: "urn:factory:usage:MeasurementQuality:1" },
    availability: { type: "string", enum: ["available", "limited", "unavailable", "unknown"] },
    reservation: {
      description:
        "The reservation capability the provider has demonstrated; demand estimates are a separate contract.",
      type: "string",
      enum: ["exact", "concurrency_only", "none"],
    },
    evidenceRef: { $ref: "urn:factory:common:Id:1" },
  },
};
function validate36(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:usage:QuotaState:1" */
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
    if (data.revision === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "revision" },
        message: "must have required property '" + "revision" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.windows === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "windows" },
        message: "must have required property '" + "windows" + "'",
      };
      if (vErrors === null) {
        vErrors = [err4];
      } else {
        vErrors.push(err4);
      }
      errors++;
    }
    if (data.observedAt === undefined) {
      const err5 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "observedAt" },
        message: "must have required property '" + "observedAt" + "'",
      };
      if (vErrors === null) {
        vErrors = [err5];
      } else {
        vErrors.push(err5);
      }
      errors++;
    }
    if (data.freshness === undefined) {
      const err6 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "freshness" },
        message: "must have required property '" + "freshness" + "'",
      };
      if (vErrors === null) {
        vErrors = [err6];
      } else {
        vErrors.push(err6);
      }
      errors++;
    }
    if (data.measurementQuality === undefined) {
      const err7 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "measurementQuality" },
        message: "must have required property '" + "measurementQuality" + "'",
      };
      if (vErrors === null) {
        vErrors = [err7];
      } else {
        vErrors.push(err7);
      }
      errors++;
    }
    if (data.availability === undefined) {
      const err8 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "availability" },
        message: "must have required property '" + "availability" + "'",
      };
      if (vErrors === null) {
        vErrors = [err8];
      } else {
        vErrors.push(err8);
      }
      errors++;
    }
    if (data.reservation === undefined) {
      const err9 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "reservation" },
        message: "must have required property '" + "reservation" + "'",
      };
      if (vErrors === null) {
        vErrors = [err9];
      } else {
        vErrors.push(err9);
      }
      errors++;
    }
    if (data.evidenceRef === undefined) {
      const err10 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "evidenceRef" },
        message: "must have required property '" + "evidenceRef" + "'",
      };
      if (vErrors === null) {
        vErrors = [err10];
      } else {
        vErrors.push(err10);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!func1.call(schema69.properties, key0)) {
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
    if (data.schemaVersion !== undefined) {
      let data0 = data.schemaVersion;
      if (!(typeof data0 == "number" && !(data0 % 1) && !isNaN(data0) && isFinite(data0))) {
        const err12 = {
          instancePath: instancePath + "/schemaVersion",
          schemaPath: "#/properties/schemaVersion/type",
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
      if (typeof data0 == "number" && isFinite(data0)) {
        if (data0 > 9007199254740991 || isNaN(data0)) {
          const err13 = {
            instancePath: instancePath + "/schemaVersion",
            schemaPath: "#/properties/schemaVersion/maximum",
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
        if (data0 < 1 || isNaN(data0)) {
          const err14 = {
            instancePath: instancePath + "/schemaVersion",
            schemaPath: "#/properties/schemaVersion/minimum",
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
    if (data.provider !== undefined) {
      let data1 = data.provider;
      if (typeof data1 === "string") {
        if (!pattern52.test(data1)) {
          const err15 = {
            instancePath: instancePath + "/provider",
            schemaPath: "#/properties/provider/pattern",
            keyword: "pattern",
            params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
            message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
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
          instancePath: instancePath + "/provider",
          schemaPath: "#/properties/provider/type",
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
    if (data.providerAccountRef !== undefined) {
      let data2 = data.providerAccountRef;
      if (typeof data2 === "string") {
        if (!pattern4.test(data2)) {
          const err17 = {
            instancePath: instancePath + "/providerAccountRef",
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
          instancePath: instancePath + "/providerAccountRef",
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
    if (data.revision !== undefined) {
      let data3 = data.revision;
      if (!(typeof data3 == "number" && !(data3 % 1) && !isNaN(data3) && isFinite(data3))) {
        const err19 = {
          instancePath: instancePath + "/revision",
          schemaPath: "#/properties/revision/type",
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
      if (typeof data3 == "number" && isFinite(data3)) {
        if (data3 > 9007199254740991 || isNaN(data3)) {
          const err20 = {
            instancePath: instancePath + "/revision",
            schemaPath: "#/properties/revision/maximum",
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
        if (data3 < 0 || isNaN(data3)) {
          const err21 = {
            instancePath: instancePath + "/revision",
            schemaPath: "#/properties/revision/minimum",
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
    if (data.windows !== undefined) {
      let data4 = data.windows;
      if (Array.isArray(data4)) {
        const len0 = data4.length;
        for (let i0 = 0; i0 < len0; i0++) {
          if (
            !validate33(data4[i0], {
              instancePath: instancePath + "/windows/" + i0,
              parentData: data4,
              parentDataProperty: i0,
              rootData,
              dynamicAnchors,
            })
          ) {
            vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
            errors = vErrors.length;
          }
        }
      } else {
        const err22 = {
          instancePath: instancePath + "/windows",
          schemaPath: "#/properties/windows/type",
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
      let data6 = data.observedAt;
      if (typeof data6 === "string") {
        if (!pattern11.test(data6)) {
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
        if (!formats0(data6)) {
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
    if (data.freshness !== undefined) {
      let data7 = data.freshness;
      if (typeof data7 !== "string") {
        const err26 = {
          instancePath: instancePath + "/freshness",
          schemaPath: "#/properties/freshness/type",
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
      if (!(data7 === "fresh" || data7 === "stale" || data7 === "unknown")) {
        const err27 = {
          instancePath: instancePath + "/freshness",
          schemaPath: "#/properties/freshness/enum",
          keyword: "enum",
          params: { allowedValues: schema69.properties.freshness.enum },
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
    if (data.measurementQuality !== undefined) {
      let data8 = data.measurementQuality;
      if (typeof data8 !== "string") {
        const err28 = {
          instancePath: instancePath + "/measurementQuality",
          schemaPath: "urn:factory:usage:MeasurementQuality:1/type",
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
      if (!(data8 === "measured" || data8 === "reported" || data8 === "estimated")) {
        const err29 = {
          instancePath: instancePath + "/measurementQuality",
          schemaPath: "urn:factory:usage:MeasurementQuality:1/enum",
          keyword: "enum",
          params: { allowedValues: schema44.enum },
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
    if (data.availability !== undefined) {
      let data9 = data.availability;
      if (typeof data9 !== "string") {
        const err30 = {
          instancePath: instancePath + "/availability",
          schemaPath: "#/properties/availability/type",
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
      if (!(data9 === "available" || data9 === "limited" || data9 === "unavailable" || data9 === "unknown")) {
        const err31 = {
          instancePath: instancePath + "/availability",
          schemaPath: "#/properties/availability/enum",
          keyword: "enum",
          params: { allowedValues: schema69.properties.availability.enum },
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
    if (data.reservation !== undefined) {
      let data10 = data.reservation;
      if (typeof data10 !== "string") {
        const err32 = {
          instancePath: instancePath + "/reservation",
          schemaPath: "#/properties/reservation/type",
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
      if (!(data10 === "exact" || data10 === "concurrency_only" || data10 === "none")) {
        const err33 = {
          instancePath: instancePath + "/reservation",
          schemaPath: "#/properties/reservation/enum",
          keyword: "enum",
          params: { allowedValues: schema69.properties.reservation.enum },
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
    if (data.evidenceRef !== undefined) {
      let data11 = data.evidenceRef;
      if (typeof data11 === "string") {
        if (!pattern4.test(data11)) {
          const err34 = {
            instancePath: instancePath + "/evidenceRef",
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
          instancePath: instancePath + "/evidenceRef",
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
  validate36.errors = vErrors;
  return errors === 0;
}
validate36.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateQuotaTurn = validate38;
const schema74 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:usage:QuotaTurn:1",
  title: "QuotaTurn",
  $comment: "lifecycle: draft.",
  description:
    "One confirmed refusal or committed success for a turn attempt. Report the same observation time on redelivery. Only a limit can name a reset. A success clears elapsed retries without reporting a balance.",
  type: "object",
  additionalProperties: false,
  required: ["account", "logicalTurn", "fence", "observedAt", "outcome"],
  properties: {
    account: { $ref: "urn:factory:usage:QuotaQuery:1" },
    logicalTurn: { $ref: "urn:factory:common:LogicalTurn:1" },
    fence: { $ref: "urn:factory:common:Fence:1" },
    observedAt: { $ref: "urn:factory:common:Instant:1" },
    outcome: { type: "string", enum: ["limit", "outage", "success"] },
    resetsAt: { $ref: "urn:factory:common:Instant:1" },
  },
};
const schema75 = {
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
const schema77 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:AssignmentId:1",
  title: "AssignmentId",
  description: "An assignment of a work item to an agent (kernel AssignmentId).",
  type: "string",
  pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$",
  "x-factory-brand": "AssignmentId",
};
const schema78 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:TurnSeq:1",
  title: "TurnSeq",
  description: "The sequence number of a logical turn within its assignment (kernel TurnSeq).",
  type: "integer",
  minimum: 0,
  maximum: 9007199254740991,
  "x-factory-brand": "TurnSeq",
};
function validate40(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:common:LogicalTurn:1" */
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
  validate40.errors = vErrors;
  return errors === 0;
}
validate40.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
const schema79 = {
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
const schema81 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:AttemptId:1",
  title: "AttemptId",
  description: "One attempt of a run (kernel AttemptId); a recovered run gets a new one.",
  type: "string",
  pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$",
  "x-factory-brand": "AttemptId",
};
function validate42(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:common:Fence:1" */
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
  validate42.errors = vErrors;
  return errors === 0;
}
validate42.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
function validate38(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:usage:QuotaTurn:1" */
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
    if (data.account === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "account" },
        message: "must have required property '" + "account" + "'",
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
        schemaPath: "#/required",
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
        schemaPath: "#/required",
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
          key0 === "account" ||
          key0 === "logicalTurn" ||
          key0 === "fence" ||
          key0 === "observedAt" ||
          key0 === "outcome" ||
          key0 === "resetsAt"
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
    if (data.account !== undefined) {
      if (
        !validate35(data.account, {
          instancePath: instancePath + "/account",
          parentData: data,
          parentDataProperty: "account",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate35.errors : vErrors.concat(validate35.errors);
        errors = vErrors.length;
      }
    }
    if (data.logicalTurn !== undefined) {
      if (
        !validate40(data.logicalTurn, {
          instancePath: instancePath + "/logicalTurn",
          parentData: data,
          parentDataProperty: "logicalTurn",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate40.errors : vErrors.concat(validate40.errors);
        errors = vErrors.length;
      }
    }
    if (data.fence !== undefined) {
      if (
        !validate42(data.fence, {
          instancePath: instancePath + "/fence",
          parentData: data,
          parentDataProperty: "fence",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate42.errors : vErrors.concat(validate42.errors);
        errors = vErrors.length;
      }
    }
    if (data.observedAt !== undefined) {
      let data3 = data.observedAt;
      if (typeof data3 === "string") {
        if (!pattern11.test(data3)) {
          const err6 = {
            instancePath: instancePath + "/observedAt",
            schemaPath: "urn:factory:common:Instant:1/pattern",
            keyword: "pattern",
            params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" },
            message: 'must match pattern "' + "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err6];
          } else {
            vErrors.push(err6);
          }
          errors++;
        }
        if (!formats0(data3)) {
          const err7 = {
            instancePath: instancePath + "/observedAt",
            schemaPath: "urn:factory:common:Instant:1/format",
            keyword: "format",
            params: { format: "date-time" },
            message: 'must match format "' + "date-time" + '"',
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
          instancePath: instancePath + "/observedAt",
          schemaPath: "urn:factory:common:Instant:1/type",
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
    if (data.outcome !== undefined) {
      let data4 = data.outcome;
      if (typeof data4 !== "string") {
        const err9 = {
          instancePath: instancePath + "/outcome",
          schemaPath: "#/properties/outcome/type",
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
      if (!(data4 === "limit" || data4 === "outage" || data4 === "success")) {
        const err10 = {
          instancePath: instancePath + "/outcome",
          schemaPath: "#/properties/outcome/enum",
          keyword: "enum",
          params: { allowedValues: schema74.properties.outcome.enum },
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
    if (data.resetsAt !== undefined) {
      let data5 = data.resetsAt;
      if (typeof data5 === "string") {
        if (!pattern11.test(data5)) {
          const err11 = {
            instancePath: instancePath + "/resetsAt",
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
        if (!formats0(data5)) {
          const err12 = {
            instancePath: instancePath + "/resetsAt",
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
          instancePath: instancePath + "/resetsAt",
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
  validate38.errors = vErrors;
  return errors === 0;
}
validate38.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateQuotaWindow = validate33;
export const validateRunConversation = validate44;
function validate44(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:usage:RunConversation:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate44.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (
    !(
      data === null ||
      data === "started" ||
      data === "live_resumed" ||
      data === "resumed" ||
      data === "round_resumed" ||
      data === "quota" ||
      data === "too_long" ||
      data === "refused" ||
      data === "work_unread" ||
      data === "objective_changed" ||
      data === "permissions_changed" ||
      data === "account_changed" ||
      data === "tools_changed" ||
      data === "program_changed" ||
      data === "setup_changed" ||
      data === "binding_changed" ||
      data === "workspace_missing" ||
      data === "unsupported" ||
      data === "missing" ||
      data === "stalled"
    )
  ) {
    const err0 = {
      instancePath,
      schemaPath: "#/enum",
      keyword: "enum",
      params: { allowedValues: schema37.enum },
      message: "must be equal to one of the allowed values",
    };
    if (vErrors === null) {
      vErrors = [err0];
    } else {
      vErrors.push(err0);
    }
    errors++;
  }
  validate44.errors = vErrors;
  return errors === 0;
}
validate44.evaluated = { dynamicProps: false, dynamicItems: false };
export const validateSpendMonth = validate25;
export const validateSpendRollup = validate45;
const schema85 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:usage:SpendRollup:1",
  title: "SpendRollup",
  description:
    "The spend of an item (own) or of its spawn lineage from that root (chain), at one consistent snapshot (asOfCursor). Members are deduplicated and include the root; an own rollup has the root alone, and every per-item entry and component names a member (rule spend-members). Currencies, units and qualities stay separate (rule keys-distinct). An unavailable cost is listed as an unavailable component, never counted as zero, and a rollup with an unavailable cost, a hidden member or a corrupt cycle is incomplete and says why, so a partial view never passes as a complete total (rule spend-completeness).",
  type: "object",
  additionalProperties: false,
  required: [
    "projectId",
    "rootItemId",
    "asOfCursor",
    "scope",
    "includedItemIds",
    "byItem",
    "totalsByCurrency",
    "quantitiesByUnit",
    "estimatedComponents",
    "unavailableComponents",
    "completeness",
    "gaps",
    "evidenceRefs",
  ],
  properties: {
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    rootItemId: { $ref: "urn:factory:common:ItemId:1" },
    asOfCursor: { $ref: "urn:factory:common:Id:1" },
    scope: { type: "string", enum: ["own", "chain"] },
    includedItemIds: {
      type: "array",
      minItems: 1,
      uniqueItems: true,
      "x-factory-set": true,
      items: { $ref: "urn:factory:common:ItemId:1" },
    },
    byItem: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["itemId", "totalsByCurrency", "quantitiesByUnit"],
        properties: {
          itemId: { $ref: "urn:factory:common:ItemId:1" },
          totalsByCurrency: { type: "array", items: { $ref: "urn:factory:usage:SpendTotal:1" } },
          quantitiesByUnit: { type: "array", items: { $ref: "urn:factory:usage:UsageQuantity:1" } },
        },
      },
    },
    totalsByCurrency: { type: "array", items: { $ref: "urn:factory:usage:SpendTotal:1" } },
    quantitiesByUnit: { type: "array", items: { $ref: "urn:factory:usage:UsageQuantity:1" } },
    estimatedComponents: {
      description: "The usage entries whose quantity or cost is estimated.",
      type: "array",
      uniqueItems: true,
      "x-factory-set": true,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["itemId", "usageId"],
        properties: { itemId: { $ref: "urn:factory:common:ItemId:1" }, usageId: { $ref: "urn:factory:common:Id:1" } },
      },
    },
    unavailableComponents: {
      description: "The usage entries whose cost is unknown; none of them is counted in a total.",
      type: "array",
      uniqueItems: true,
      "x-factory-set": true,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["itemId", "usageId"],
        properties: { itemId: { $ref: "urn:factory:common:ItemId:1" }, usageId: { $ref: "urn:factory:common:Id:1" } },
      },
    },
    completeness: { type: "string", enum: ["complete", "incomplete"] },
    gaps: {
      description: "Why the rollup is incomplete; empty exactly when it is complete.",
      type: "array",
      uniqueItems: true,
      "x-factory-set": true,
      items: { type: "string", enum: ["unavailable_cost", "hidden_members", "corrupt_cycle"] },
    },
    evidenceRefs: {
      type: "array",
      uniqueItems: true,
      "x-factory-set": true,
      items: { $ref: "urn:factory:common:Id:1" },
    },
  },
};
const func0 = req2.default;
const schema91 = {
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
const schema92 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:Money:1",
  title: "Money",
  description: "An exact decimal amount with its currency or unit; never a binary floating-point number.",
  type: "object",
  additionalProperties: false,
  required: ["amount", "currency"],
  properties: { amount: { type: "string", pattern: "^-?\\d+(\\.\\d+)?$" }, currency: { type: "string", minLength: 1 } },
};
const pattern78 = new RegExp("^-?\\d+(\\.\\d+)?$", "u");
function validate46(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:usage:SpendTotal:1" */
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
            if (!pattern78.test(data1)) {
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
            if (func3(data2) < 1) {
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
          params: { allowedValues: schema44.enum },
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
  validate46.errors = vErrors;
  return errors === 0;
}
validate46.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
const schema94 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:usage:UsageQuantity:1",
  title: "UsageQuantity",
  description:
    "A quantity in one unit at one measurement quality. A list of them is keyed by (unit, measurementQuality) (rule keys-distinct).",
  type: "object",
  additionalProperties: false,
  required: ["unit", "quantity", "measurementQuality"],
  properties: {
    unit: { type: "string", pattern: "^[a-z][a-z0-9_]{0,63}$" },
    quantity: { type: "integer", minimum: 0, maximum: 9007199254740991 },
    measurementQuality: { $ref: "urn:factory:usage:MeasurementQuality:1" },
  },
};
function validate48(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:usage:UsageQuantity:1" */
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
    if (data.unit === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "unit" },
        message: "must have required property '" + "unit" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.quantity === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "quantity" },
        message: "must have required property '" + "quantity" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.measurementQuality === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "measurementQuality" },
        message: "must have required property '" + "measurementQuality" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "unit" || key0 === "quantity" || key0 === "measurementQuality")) {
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
    if (data.unit !== undefined) {
      let data0 = data.unit;
      if (typeof data0 === "string") {
        if (!pattern51.test(data0)) {
          const err4 = {
            instancePath: instancePath + "/unit",
            schemaPath: "#/properties/unit/pattern",
            keyword: "pattern",
            params: { pattern: "^[a-z][a-z0-9_]{0,63}$" },
            message: 'must match pattern "' + "^[a-z][a-z0-9_]{0,63}$" + '"',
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
          instancePath: instancePath + "/unit",
          schemaPath: "#/properties/unit/type",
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
    if (data.quantity !== undefined) {
      let data1 = data.quantity;
      if (!(typeof data1 == "number" && !(data1 % 1) && !isNaN(data1) && isFinite(data1))) {
        const err6 = {
          instancePath: instancePath + "/quantity",
          schemaPath: "#/properties/quantity/type",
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
            instancePath: instancePath + "/quantity",
            schemaPath: "#/properties/quantity/maximum",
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
            instancePath: instancePath + "/quantity",
            schemaPath: "#/properties/quantity/minimum",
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
    if (data.measurementQuality !== undefined) {
      let data2 = data.measurementQuality;
      if (typeof data2 !== "string") {
        const err9 = {
          instancePath: instancePath + "/measurementQuality",
          schemaPath: "urn:factory:usage:MeasurementQuality:1/type",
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
      if (!(data2 === "measured" || data2 === "reported" || data2 === "estimated")) {
        const err10 = {
          instancePath: instancePath + "/measurementQuality",
          schemaPath: "urn:factory:usage:MeasurementQuality:1/enum",
          keyword: "enum",
          params: { allowedValues: schema44.enum },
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
  validate48.errors = vErrors;
  return errors === 0;
}
validate48.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
function validate45(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:usage:SpendRollup:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate45.evaluated;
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
    if (data.rootItemId === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "rootItemId" },
        message: "must have required property '" + "rootItemId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.asOfCursor === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "asOfCursor" },
        message: "must have required property '" + "asOfCursor" + "'",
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
    if (data.includedItemIds === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "includedItemIds" },
        message: "must have required property '" + "includedItemIds" + "'",
      };
      if (vErrors === null) {
        vErrors = [err4];
      } else {
        vErrors.push(err4);
      }
      errors++;
    }
    if (data.byItem === undefined) {
      const err5 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "byItem" },
        message: "must have required property '" + "byItem" + "'",
      };
      if (vErrors === null) {
        vErrors = [err5];
      } else {
        vErrors.push(err5);
      }
      errors++;
    }
    if (data.totalsByCurrency === undefined) {
      const err6 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "totalsByCurrency" },
        message: "must have required property '" + "totalsByCurrency" + "'",
      };
      if (vErrors === null) {
        vErrors = [err6];
      } else {
        vErrors.push(err6);
      }
      errors++;
    }
    if (data.quantitiesByUnit === undefined) {
      const err7 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "quantitiesByUnit" },
        message: "must have required property '" + "quantitiesByUnit" + "'",
      };
      if (vErrors === null) {
        vErrors = [err7];
      } else {
        vErrors.push(err7);
      }
      errors++;
    }
    if (data.estimatedComponents === undefined) {
      const err8 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "estimatedComponents" },
        message: "must have required property '" + "estimatedComponents" + "'",
      };
      if (vErrors === null) {
        vErrors = [err8];
      } else {
        vErrors.push(err8);
      }
      errors++;
    }
    if (data.unavailableComponents === undefined) {
      const err9 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "unavailableComponents" },
        message: "must have required property '" + "unavailableComponents" + "'",
      };
      if (vErrors === null) {
        vErrors = [err9];
      } else {
        vErrors.push(err9);
      }
      errors++;
    }
    if (data.completeness === undefined) {
      const err10 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "completeness" },
        message: "must have required property '" + "completeness" + "'",
      };
      if (vErrors === null) {
        vErrors = [err10];
      } else {
        vErrors.push(err10);
      }
      errors++;
    }
    if (data.gaps === undefined) {
      const err11 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "gaps" },
        message: "must have required property '" + "gaps" + "'",
      };
      if (vErrors === null) {
        vErrors = [err11];
      } else {
        vErrors.push(err11);
      }
      errors++;
    }
    if (data.evidenceRefs === undefined) {
      const err12 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "evidenceRefs" },
        message: "must have required property '" + "evidenceRefs" + "'",
      };
      if (vErrors === null) {
        vErrors = [err12];
      } else {
        vErrors.push(err12);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!func1.call(schema85.properties, key0)) {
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
    if (data.rootItemId !== undefined) {
      let data1 = data.rootItemId;
      if (typeof data1 === "string") {
        if (!pattern4.test(data1)) {
          const err16 = {
            instancePath: instancePath + "/rootItemId",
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
          instancePath: instancePath + "/rootItemId",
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
    if (data.asOfCursor !== undefined) {
      let data2 = data.asOfCursor;
      if (typeof data2 === "string") {
        if (!pattern4.test(data2)) {
          const err18 = {
            instancePath: instancePath + "/asOfCursor",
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
          instancePath: instancePath + "/asOfCursor",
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
    if (data.scope !== undefined) {
      let data3 = data.scope;
      if (typeof data3 !== "string") {
        const err20 = {
          instancePath: instancePath + "/scope",
          schemaPath: "#/properties/scope/type",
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
      if (!(data3 === "own" || data3 === "chain")) {
        const err21 = {
          instancePath: instancePath + "/scope",
          schemaPath: "#/properties/scope/enum",
          keyword: "enum",
          params: { allowedValues: schema85.properties.scope.enum },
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
    if (data.includedItemIds !== undefined) {
      let data4 = data.includedItemIds;
      if (Array.isArray(data4)) {
        if (data4.length < 1) {
          const err22 = {
            instancePath: instancePath + "/includedItemIds",
            schemaPath: "#/properties/includedItemIds/minItems",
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
        const len0 = data4.length;
        for (let i0 = 0; i0 < len0; i0++) {
          let data5 = data4[i0];
          if (typeof data5 === "string") {
            if (!pattern4.test(data5)) {
              const err23 = {
                instancePath: instancePath + "/includedItemIds/" + i0,
                schemaPath: "urn:factory:common:ItemId:1/pattern",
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
              instancePath: instancePath + "/includedItemIds/" + i0,
              schemaPath: "urn:factory:common:ItemId:1/type",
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
        let i1 = data4.length;
        let j0;
        if (i1 > 1) {
          outer0: for (; i1--; ) {
            for (j0 = i1; j0--; ) {
              if (func0(data4[i1], data4[j0])) {
                const err25 = {
                  instancePath: instancePath + "/includedItemIds",
                  schemaPath: "#/properties/includedItemIds/uniqueItems",
                  keyword: "uniqueItems",
                  params: { i: i1, j: j0 },
                  message: "must NOT have duplicate items (items ## " + j0 + " and " + i1 + " are identical)",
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
          instancePath: instancePath + "/includedItemIds",
          schemaPath: "#/properties/includedItemIds/type",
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
    if (data.byItem !== undefined) {
      let data6 = data.byItem;
      if (Array.isArray(data6)) {
        const len1 = data6.length;
        for (let i2 = 0; i2 < len1; i2++) {
          let data7 = data6[i2];
          if (data7 && typeof data7 == "object" && !Array.isArray(data7)) {
            if (data7.itemId === undefined) {
              const err27 = {
                instancePath: instancePath + "/byItem/" + i2,
                schemaPath: "#/properties/byItem/items/required",
                keyword: "required",
                params: { missingProperty: "itemId" },
                message: "must have required property '" + "itemId" + "'",
              };
              if (vErrors === null) {
                vErrors = [err27];
              } else {
                vErrors.push(err27);
              }
              errors++;
            }
            if (data7.totalsByCurrency === undefined) {
              const err28 = {
                instancePath: instancePath + "/byItem/" + i2,
                schemaPath: "#/properties/byItem/items/required",
                keyword: "required",
                params: { missingProperty: "totalsByCurrency" },
                message: "must have required property '" + "totalsByCurrency" + "'",
              };
              if (vErrors === null) {
                vErrors = [err28];
              } else {
                vErrors.push(err28);
              }
              errors++;
            }
            if (data7.quantitiesByUnit === undefined) {
              const err29 = {
                instancePath: instancePath + "/byItem/" + i2,
                schemaPath: "#/properties/byItem/items/required",
                keyword: "required",
                params: { missingProperty: "quantitiesByUnit" },
                message: "must have required property '" + "quantitiesByUnit" + "'",
              };
              if (vErrors === null) {
                vErrors = [err29];
              } else {
                vErrors.push(err29);
              }
              errors++;
            }
            for (const key1 in data7) {
              if (!(key1 === "itemId" || key1 === "totalsByCurrency" || key1 === "quantitiesByUnit")) {
                const err30 = {
                  instancePath: instancePath + "/byItem/" + i2,
                  schemaPath: "#/properties/byItem/items/additionalProperties",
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
            if (data7.itemId !== undefined) {
              let data8 = data7.itemId;
              if (typeof data8 === "string") {
                if (!pattern4.test(data8)) {
                  const err31 = {
                    instancePath: instancePath + "/byItem/" + i2 + "/itemId",
                    schemaPath: "urn:factory:common:ItemId:1/pattern",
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
                  instancePath: instancePath + "/byItem/" + i2 + "/itemId",
                  schemaPath: "urn:factory:common:ItemId:1/type",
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
            if (data7.totalsByCurrency !== undefined) {
              let data9 = data7.totalsByCurrency;
              if (Array.isArray(data9)) {
                const len2 = data9.length;
                for (let i3 = 0; i3 < len2; i3++) {
                  if (
                    !validate46(data9[i3], {
                      instancePath: instancePath + "/byItem/" + i2 + "/totalsByCurrency/" + i3,
                      parentData: data9,
                      parentDataProperty: i3,
                      rootData,
                      dynamicAnchors,
                    })
                  ) {
                    vErrors = vErrors === null ? validate46.errors : vErrors.concat(validate46.errors);
                    errors = vErrors.length;
                  }
                }
              } else {
                const err33 = {
                  instancePath: instancePath + "/byItem/" + i2 + "/totalsByCurrency",
                  schemaPath: "#/properties/byItem/items/properties/totalsByCurrency/type",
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
            if (data7.quantitiesByUnit !== undefined) {
              let data11 = data7.quantitiesByUnit;
              if (Array.isArray(data11)) {
                const len3 = data11.length;
                for (let i4 = 0; i4 < len3; i4++) {
                  if (
                    !validate48(data11[i4], {
                      instancePath: instancePath + "/byItem/" + i2 + "/quantitiesByUnit/" + i4,
                      parentData: data11,
                      parentDataProperty: i4,
                      rootData,
                      dynamicAnchors,
                    })
                  ) {
                    vErrors = vErrors === null ? validate48.errors : vErrors.concat(validate48.errors);
                    errors = vErrors.length;
                  }
                }
              } else {
                const err34 = {
                  instancePath: instancePath + "/byItem/" + i2 + "/quantitiesByUnit",
                  schemaPath: "#/properties/byItem/items/properties/quantitiesByUnit/type",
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
              instancePath: instancePath + "/byItem/" + i2,
              schemaPath: "#/properties/byItem/items/type",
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
          instancePath: instancePath + "/byItem",
          schemaPath: "#/properties/byItem/type",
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
    if (data.totalsByCurrency !== undefined) {
      let data13 = data.totalsByCurrency;
      if (Array.isArray(data13)) {
        const len4 = data13.length;
        for (let i5 = 0; i5 < len4; i5++) {
          if (
            !validate46(data13[i5], {
              instancePath: instancePath + "/totalsByCurrency/" + i5,
              parentData: data13,
              parentDataProperty: i5,
              rootData,
              dynamicAnchors,
            })
          ) {
            vErrors = vErrors === null ? validate46.errors : vErrors.concat(validate46.errors);
            errors = vErrors.length;
          }
        }
      } else {
        const err37 = {
          instancePath: instancePath + "/totalsByCurrency",
          schemaPath: "#/properties/totalsByCurrency/type",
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
    if (data.quantitiesByUnit !== undefined) {
      let data15 = data.quantitiesByUnit;
      if (Array.isArray(data15)) {
        const len5 = data15.length;
        for (let i6 = 0; i6 < len5; i6++) {
          if (
            !validate48(data15[i6], {
              instancePath: instancePath + "/quantitiesByUnit/" + i6,
              parentData: data15,
              parentDataProperty: i6,
              rootData,
              dynamicAnchors,
            })
          ) {
            vErrors = vErrors === null ? validate48.errors : vErrors.concat(validate48.errors);
            errors = vErrors.length;
          }
        }
      } else {
        const err38 = {
          instancePath: instancePath + "/quantitiesByUnit",
          schemaPath: "#/properties/quantitiesByUnit/type",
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
    if (data.estimatedComponents !== undefined) {
      let data17 = data.estimatedComponents;
      if (Array.isArray(data17)) {
        const len6 = data17.length;
        for (let i7 = 0; i7 < len6; i7++) {
          let data18 = data17[i7];
          if (data18 && typeof data18 == "object" && !Array.isArray(data18)) {
            if (data18.itemId === undefined) {
              const err39 = {
                instancePath: instancePath + "/estimatedComponents/" + i7,
                schemaPath: "#/properties/estimatedComponents/items/required",
                keyword: "required",
                params: { missingProperty: "itemId" },
                message: "must have required property '" + "itemId" + "'",
              };
              if (vErrors === null) {
                vErrors = [err39];
              } else {
                vErrors.push(err39);
              }
              errors++;
            }
            if (data18.usageId === undefined) {
              const err40 = {
                instancePath: instancePath + "/estimatedComponents/" + i7,
                schemaPath: "#/properties/estimatedComponents/items/required",
                keyword: "required",
                params: { missingProperty: "usageId" },
                message: "must have required property '" + "usageId" + "'",
              };
              if (vErrors === null) {
                vErrors = [err40];
              } else {
                vErrors.push(err40);
              }
              errors++;
            }
            for (const key2 in data18) {
              if (!(key2 === "itemId" || key2 === "usageId")) {
                const err41 = {
                  instancePath: instancePath + "/estimatedComponents/" + i7,
                  schemaPath: "#/properties/estimatedComponents/items/additionalProperties",
                  keyword: "additionalProperties",
                  params: { additionalProperty: key2 },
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
            if (data18.itemId !== undefined) {
              let data19 = data18.itemId;
              if (typeof data19 === "string") {
                if (!pattern4.test(data19)) {
                  const err42 = {
                    instancePath: instancePath + "/estimatedComponents/" + i7 + "/itemId",
                    schemaPath: "urn:factory:common:ItemId:1/pattern",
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
                  instancePath: instancePath + "/estimatedComponents/" + i7 + "/itemId",
                  schemaPath: "urn:factory:common:ItemId:1/type",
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
            if (data18.usageId !== undefined) {
              let data20 = data18.usageId;
              if (typeof data20 === "string") {
                if (!pattern4.test(data20)) {
                  const err44 = {
                    instancePath: instancePath + "/estimatedComponents/" + i7 + "/usageId",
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
                  instancePath: instancePath + "/estimatedComponents/" + i7 + "/usageId",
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
              instancePath: instancePath + "/estimatedComponents/" + i7,
              schemaPath: "#/properties/estimatedComponents/items/type",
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
        }
        let i8 = data17.length;
        let j1;
        if (i8 > 1) {
          outer1: for (; i8--; ) {
            for (j1 = i8; j1--; ) {
              if (func0(data17[i8], data17[j1])) {
                const err47 = {
                  instancePath: instancePath + "/estimatedComponents",
                  schemaPath: "#/properties/estimatedComponents/uniqueItems",
                  keyword: "uniqueItems",
                  params: { i: i8, j: j1 },
                  message: "must NOT have duplicate items (items ## " + j1 + " and " + i8 + " are identical)",
                };
                if (vErrors === null) {
                  vErrors = [err47];
                } else {
                  vErrors.push(err47);
                }
                errors++;
                break outer1;
              }
            }
          }
        }
      } else {
        const err48 = {
          instancePath: instancePath + "/estimatedComponents",
          schemaPath: "#/properties/estimatedComponents/type",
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
    if (data.unavailableComponents !== undefined) {
      let data21 = data.unavailableComponents;
      if (Array.isArray(data21)) {
        const len7 = data21.length;
        for (let i9 = 0; i9 < len7; i9++) {
          let data22 = data21[i9];
          if (data22 && typeof data22 == "object" && !Array.isArray(data22)) {
            if (data22.itemId === undefined) {
              const err49 = {
                instancePath: instancePath + "/unavailableComponents/" + i9,
                schemaPath: "#/properties/unavailableComponents/items/required",
                keyword: "required",
                params: { missingProperty: "itemId" },
                message: "must have required property '" + "itemId" + "'",
              };
              if (vErrors === null) {
                vErrors = [err49];
              } else {
                vErrors.push(err49);
              }
              errors++;
            }
            if (data22.usageId === undefined) {
              const err50 = {
                instancePath: instancePath + "/unavailableComponents/" + i9,
                schemaPath: "#/properties/unavailableComponents/items/required",
                keyword: "required",
                params: { missingProperty: "usageId" },
                message: "must have required property '" + "usageId" + "'",
              };
              if (vErrors === null) {
                vErrors = [err50];
              } else {
                vErrors.push(err50);
              }
              errors++;
            }
            for (const key3 in data22) {
              if (!(key3 === "itemId" || key3 === "usageId")) {
                const err51 = {
                  instancePath: instancePath + "/unavailableComponents/" + i9,
                  schemaPath: "#/properties/unavailableComponents/items/additionalProperties",
                  keyword: "additionalProperties",
                  params: { additionalProperty: key3 },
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
            if (data22.itemId !== undefined) {
              let data23 = data22.itemId;
              if (typeof data23 === "string") {
                if (!pattern4.test(data23)) {
                  const err52 = {
                    instancePath: instancePath + "/unavailableComponents/" + i9 + "/itemId",
                    schemaPath: "urn:factory:common:ItemId:1/pattern",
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
                  instancePath: instancePath + "/unavailableComponents/" + i9 + "/itemId",
                  schemaPath: "urn:factory:common:ItemId:1/type",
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
            if (data22.usageId !== undefined) {
              let data24 = data22.usageId;
              if (typeof data24 === "string") {
                if (!pattern4.test(data24)) {
                  const err54 = {
                    instancePath: instancePath + "/unavailableComponents/" + i9 + "/usageId",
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
                  instancePath: instancePath + "/unavailableComponents/" + i9 + "/usageId",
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
              instancePath: instancePath + "/unavailableComponents/" + i9,
              schemaPath: "#/properties/unavailableComponents/items/type",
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
        }
        let i10 = data21.length;
        let j2;
        if (i10 > 1) {
          outer2: for (; i10--; ) {
            for (j2 = i10; j2--; ) {
              if (func0(data21[i10], data21[j2])) {
                const err57 = {
                  instancePath: instancePath + "/unavailableComponents",
                  schemaPath: "#/properties/unavailableComponents/uniqueItems",
                  keyword: "uniqueItems",
                  params: { i: i10, j: j2 },
                  message: "must NOT have duplicate items (items ## " + j2 + " and " + i10 + " are identical)",
                };
                if (vErrors === null) {
                  vErrors = [err57];
                } else {
                  vErrors.push(err57);
                }
                errors++;
                break outer2;
              }
            }
          }
        }
      } else {
        const err58 = {
          instancePath: instancePath + "/unavailableComponents",
          schemaPath: "#/properties/unavailableComponents/type",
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
    if (data.completeness !== undefined) {
      let data25 = data.completeness;
      if (typeof data25 !== "string") {
        const err59 = {
          instancePath: instancePath + "/completeness",
          schemaPath: "#/properties/completeness/type",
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
      if (!(data25 === "complete" || data25 === "incomplete")) {
        const err60 = {
          instancePath: instancePath + "/completeness",
          schemaPath: "#/properties/completeness/enum",
          keyword: "enum",
          params: { allowedValues: schema85.properties.completeness.enum },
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
    if (data.gaps !== undefined) {
      let data26 = data.gaps;
      if (Array.isArray(data26)) {
        const len8 = data26.length;
        for (let i11 = 0; i11 < len8; i11++) {
          let data27 = data26[i11];
          if (typeof data27 !== "string") {
            const err61 = {
              instancePath: instancePath + "/gaps/" + i11,
              schemaPath: "#/properties/gaps/items/type",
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
          if (!(data27 === "unavailable_cost" || data27 === "hidden_members" || data27 === "corrupt_cycle")) {
            const err62 = {
              instancePath: instancePath + "/gaps/" + i11,
              schemaPath: "#/properties/gaps/items/enum",
              keyword: "enum",
              params: { allowedValues: schema85.properties.gaps.items.enum },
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
        let i12 = data26.length;
        let j3;
        if (i12 > 1) {
          const indices0 = {};
          for (; i12--; ) {
            let item0 = data26[i12];
            if (typeof item0 !== "string") {
              continue;
            }
            if (typeof indices0[item0] == "number") {
              j3 = indices0[item0];
              const err63 = {
                instancePath: instancePath + "/gaps",
                schemaPath: "#/properties/gaps/uniqueItems",
                keyword: "uniqueItems",
                params: { i: i12, j: j3 },
                message: "must NOT have duplicate items (items ## " + j3 + " and " + i12 + " are identical)",
              };
              if (vErrors === null) {
                vErrors = [err63];
              } else {
                vErrors.push(err63);
              }
              errors++;
              break;
            }
            indices0[item0] = i12;
          }
        }
      } else {
        const err64 = {
          instancePath: instancePath + "/gaps",
          schemaPath: "#/properties/gaps/type",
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
    if (data.evidenceRefs !== undefined) {
      let data28 = data.evidenceRefs;
      if (Array.isArray(data28)) {
        const len9 = data28.length;
        for (let i13 = 0; i13 < len9; i13++) {
          let data29 = data28[i13];
          if (typeof data29 === "string") {
            if (!pattern4.test(data29)) {
              const err65 = {
                instancePath: instancePath + "/evidenceRefs/" + i13,
                schemaPath: "urn:factory:common:Id:1/pattern",
                keyword: "pattern",
                params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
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
              instancePath: instancePath + "/evidenceRefs/" + i13,
              schemaPath: "urn:factory:common:Id:1/type",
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
        let i14 = data28.length;
        let j4;
        if (i14 > 1) {
          outer3: for (; i14--; ) {
            for (j4 = i14; j4--; ) {
              if (func0(data28[i14], data28[j4])) {
                const err67 = {
                  instancePath: instancePath + "/evidenceRefs",
                  schemaPath: "#/properties/evidenceRefs/uniqueItems",
                  keyword: "uniqueItems",
                  params: { i: i14, j: j4 },
                  message: "must NOT have duplicate items (items ## " + j4 + " and " + i14 + " are identical)",
                };
                if (vErrors === null) {
                  vErrors = [err67];
                } else {
                  vErrors.push(err67);
                }
                errors++;
                break outer3;
              }
            }
          }
        }
      } else {
        const err68 = {
          instancePath: instancePath + "/evidenceRefs",
          schemaPath: "#/properties/evidenceRefs/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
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
  validate45.errors = vErrors;
  return errors === 0;
}
validate45.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateSpendStart = validate28;
export const validateSpendSubtotal = validate52;
function validate52(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:usage:SpendSubtotal:1" */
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
    if (data.tokens === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "tokens" },
        message: "must have required property '" + "tokens" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.pricedUsd === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "pricedUsd" },
        message: "must have required property '" + "pricedUsd" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.atMost === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "atMost" },
        message: "must have required property '" + "atMost" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.reports === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "reports" },
        message: "must have required property '" + "reports" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.unpricedAttempts === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "unpricedAttempts" },
        message: "must have required property '" + "unpricedAttempts" + "'",
      };
      if (vErrors === null) {
        vErrors = [err4];
      } else {
        vErrors.push(err4);
      }
      errors++;
    }
    if (data.receiptDatedReports === undefined) {
      const err5 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "receiptDatedReports" },
        message: "must have required property '" + "receiptDatedReports" + "'",
      };
      if (vErrors === null) {
        vErrors = [err5];
      } else {
        vErrors.push(err5);
      }
      errors++;
    }
    if (data.pendingAttempts === undefined) {
      const err6 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "pendingAttempts" },
        message: "must have required property '" + "pendingAttempts" + "'",
      };
      if (vErrors === null) {
        vErrors = [err6];
      } else {
        vErrors.push(err6);
      }
      errors++;
    }
    if (data.missingAttempts === undefined) {
      const err7 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "missingAttempts" },
        message: "must have required property '" + "missingAttempts" + "'",
      };
      if (vErrors === null) {
        vErrors = [err7];
      } else {
        vErrors.push(err7);
      }
      errors++;
    }
    if (data.legacyTurnsWithoutReports === undefined) {
      const err8 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "legacyTurnsWithoutReports" },
        message: "must have required property '" + "legacyTurnsWithoutReports" + "'",
      };
      if (vErrors === null) {
        vErrors = [err8];
      } else {
        vErrors.push(err8);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!func1.call(schema34.properties, key0)) {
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
    if (data.tokens !== undefined) {
      let data0 = data.tokens;
      if (typeof data0 !== "string" && data0 !== null) {
        const err10 = {
          instancePath: instancePath + "/tokens",
          schemaPath: "#/properties/tokens/type",
          keyword: "type",
          params: { type: schema34.properties.tokens.type },
          message: "must be string,null",
        };
        if (vErrors === null) {
          vErrors = [err10];
        } else {
          vErrors.push(err10);
        }
        errors++;
      }
      if (typeof data0 === "string") {
        if (!pattern7.test(data0)) {
          const err11 = {
            instancePath: instancePath + "/tokens",
            schemaPath: "#/properties/tokens/pattern",
            keyword: "pattern",
            params: { pattern: "^[0-9]+$" },
            message: 'must match pattern "' + "^[0-9]+$" + '"',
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
    if (data.pricedUsd !== undefined) {
      let data1 = data.pricedUsd;
      if (typeof data1 !== "string" && data1 !== null) {
        const err12 = {
          instancePath: instancePath + "/pricedUsd",
          schemaPath: "#/properties/pricedUsd/type",
          keyword: "type",
          params: { type: schema34.properties.pricedUsd.type },
          message: "must be string,null",
        };
        if (vErrors === null) {
          vErrors = [err12];
        } else {
          vErrors.push(err12);
        }
        errors++;
      }
      if (typeof data1 === "string") {
        if (!pattern8.test(data1)) {
          const err13 = {
            instancePath: instancePath + "/pricedUsd",
            schemaPath: "#/properties/pricedUsd/pattern",
            keyword: "pattern",
            params: { pattern: "^[0-9]+\\.[0-9]{2}$" },
            message: 'must match pattern "' + "^[0-9]+\\.[0-9]{2}$" + '"',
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
    if (data.atMost !== undefined) {
      if (typeof data.atMost !== "boolean") {
        const err14 = {
          instancePath: instancePath + "/atMost",
          schemaPath: "#/properties/atMost/type",
          keyword: "type",
          params: { type: "boolean" },
          message: "must be boolean",
        };
        if (vErrors === null) {
          vErrors = [err14];
        } else {
          vErrors.push(err14);
        }
        errors++;
      }
    }
    if (data.reports !== undefined) {
      let data3 = data.reports;
      if (!(typeof data3 == "number" && !(data3 % 1) && !isNaN(data3) && isFinite(data3))) {
        const err15 = {
          instancePath: instancePath + "/reports",
          schemaPath: "#/properties/reports/type",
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
      if (typeof data3 == "number" && isFinite(data3)) {
        if (data3 > 9007199254740991 || isNaN(data3)) {
          const err16 = {
            instancePath: instancePath + "/reports",
            schemaPath: "#/properties/reports/maximum",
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
        if (data3 < 0 || isNaN(data3)) {
          const err17 = {
            instancePath: instancePath + "/reports",
            schemaPath: "#/properties/reports/minimum",
            keyword: "minimum",
            params: { comparison: ">=", limit: 0 },
            message: "must be >= 0",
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
    if (data.unpricedAttempts !== undefined) {
      let data4 = data.unpricedAttempts;
      if (!(typeof data4 == "number" && !(data4 % 1) && !isNaN(data4) && isFinite(data4))) {
        const err18 = {
          instancePath: instancePath + "/unpricedAttempts",
          schemaPath: "#/properties/unpricedAttempts/type",
          keyword: "type",
          params: { type: "integer" },
          message: "must be integer",
        };
        if (vErrors === null) {
          vErrors = [err18];
        } else {
          vErrors.push(err18);
        }
        errors++;
      }
      if (typeof data4 == "number" && isFinite(data4)) {
        if (data4 > 9007199254740991 || isNaN(data4)) {
          const err19 = {
            instancePath: instancePath + "/unpricedAttempts",
            schemaPath: "#/properties/unpricedAttempts/maximum",
            keyword: "maximum",
            params: { comparison: "<=", limit: 9007199254740991 },
            message: "must be <= 9007199254740991",
          };
          if (vErrors === null) {
            vErrors = [err19];
          } else {
            vErrors.push(err19);
          }
          errors++;
        }
        if (data4 < 0 || isNaN(data4)) {
          const err20 = {
            instancePath: instancePath + "/unpricedAttempts",
            schemaPath: "#/properties/unpricedAttempts/minimum",
            keyword: "minimum",
            params: { comparison: ">=", limit: 0 },
            message: "must be >= 0",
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
    if (data.receiptDatedReports !== undefined) {
      let data5 = data.receiptDatedReports;
      if (!(typeof data5 == "number" && !(data5 % 1) && !isNaN(data5) && isFinite(data5))) {
        const err21 = {
          instancePath: instancePath + "/receiptDatedReports",
          schemaPath: "#/properties/receiptDatedReports/type",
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
            instancePath: instancePath + "/receiptDatedReports",
            schemaPath: "#/properties/receiptDatedReports/maximum",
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
            instancePath: instancePath + "/receiptDatedReports",
            schemaPath: "#/properties/receiptDatedReports/minimum",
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
    if (data.pendingAttempts !== undefined) {
      let data6 = data.pendingAttempts;
      if (!(typeof data6 == "number" && !(data6 % 1) && !isNaN(data6) && isFinite(data6))) {
        const err24 = {
          instancePath: instancePath + "/pendingAttempts",
          schemaPath: "#/properties/pendingAttempts/type",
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
      if (typeof data6 == "number" && isFinite(data6)) {
        if (data6 > 9007199254740991 || isNaN(data6)) {
          const err25 = {
            instancePath: instancePath + "/pendingAttempts",
            schemaPath: "#/properties/pendingAttempts/maximum",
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
        if (data6 < 0 || isNaN(data6)) {
          const err26 = {
            instancePath: instancePath + "/pendingAttempts",
            schemaPath: "#/properties/pendingAttempts/minimum",
            keyword: "minimum",
            params: { comparison: ">=", limit: 0 },
            message: "must be >= 0",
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
    if (data.missingAttempts !== undefined) {
      let data7 = data.missingAttempts;
      if (!(typeof data7 == "number" && !(data7 % 1) && !isNaN(data7) && isFinite(data7))) {
        const err27 = {
          instancePath: instancePath + "/missingAttempts",
          schemaPath: "#/properties/missingAttempts/type",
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
      if (typeof data7 == "number" && isFinite(data7)) {
        if (data7 > 9007199254740991 || isNaN(data7)) {
          const err28 = {
            instancePath: instancePath + "/missingAttempts",
            schemaPath: "#/properties/missingAttempts/maximum",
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
        if (data7 < 0 || isNaN(data7)) {
          const err29 = {
            instancePath: instancePath + "/missingAttempts",
            schemaPath: "#/properties/missingAttempts/minimum",
            keyword: "minimum",
            params: { comparison: ">=", limit: 0 },
            message: "must be >= 0",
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
    if (data.legacyTurnsWithoutReports !== undefined) {
      let data8 = data.legacyTurnsWithoutReports;
      if (!(typeof data8 == "number" && !(data8 % 1) && !isNaN(data8) && isFinite(data8))) {
        const err30 = {
          instancePath: instancePath + "/legacyTurnsWithoutReports",
          schemaPath: "#/properties/legacyTurnsWithoutReports/type",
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
      if (typeof data8 == "number" && isFinite(data8)) {
        if (data8 > 9007199254740991 || isNaN(data8)) {
          const err31 = {
            instancePath: instancePath + "/legacyTurnsWithoutReports",
            schemaPath: "#/properties/legacyTurnsWithoutReports/maximum",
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
        if (data8 < 0 || isNaN(data8)) {
          const err32 = {
            instancePath: instancePath + "/legacyTurnsWithoutReports",
            schemaPath: "#/properties/legacyTurnsWithoutReports/minimum",
            keyword: "minimum",
            params: { comparison: ">=", limit: 0 },
            message: "must be >= 0",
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
  return errors === 0;
}
validate52.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateSpendTotal = validate46;
export const validateUsageEntry = validate53;
const schema102 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:usage:UsageEntry:1",
  title: "UsageEntry",
  description:
    "One measured, reported or estimated use of a provider account by a run. An unknown cost is absent, never zero and never null. A correction is a new entry naming the entry it corrects in correctionOf, never itself (rule usage-correction); readers apply it once. A history of entries is checked as a whole by checkUsageCorrections (rule correction-chain). observationRef names the observation it was measured from, which keeps its RPC, CLI or stream origin.",
  type: "object",
  additionalProperties: false,
  required: [
    "usageId",
    "projectId",
    "itemId",
    "runId",
    "providerAccountRef",
    "observationRef",
    "quantity",
    "unit",
    "measurementQuality",
  ],
  properties: {
    usageId: { $ref: "urn:factory:common:Id:1" },
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    itemId: { $ref: "urn:factory:common:ItemId:1" },
    runId: { $ref: "urn:factory:common:RunId:1" },
    attemptId: { $ref: "urn:factory:common:AttemptId:1" },
    providerAccountRef: { $ref: "urn:factory:common:Id:1" },
    observationRef: { $ref: "urn:factory:common:Id:1" },
    quantity: { type: "integer", minimum: 0, maximum: 9007199254740991 },
    unit: { type: "string", pattern: "^[a-z][a-z0-9_]{0,63}$" },
    cost: { $ref: "urn:factory:common:Money:1" },
    measurementQuality: { $ref: "urn:factory:usage:MeasurementQuality:1" },
    correctionOf: { $ref: "urn:factory:common:Id:1" },
  },
};
function validate53(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:usage:UsageEntry:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate53.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (data && typeof data == "object" && !Array.isArray(data)) {
    if (data.usageId === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "usageId" },
        message: "must have required property '" + "usageId" + "'",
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
    if (data.runId === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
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
    if (data.providerAccountRef === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "providerAccountRef" },
        message: "must have required property '" + "providerAccountRef" + "'",
      };
      if (vErrors === null) {
        vErrors = [err4];
      } else {
        vErrors.push(err4);
      }
      errors++;
    }
    if (data.observationRef === undefined) {
      const err5 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "observationRef" },
        message: "must have required property '" + "observationRef" + "'",
      };
      if (vErrors === null) {
        vErrors = [err5];
      } else {
        vErrors.push(err5);
      }
      errors++;
    }
    if (data.quantity === undefined) {
      const err6 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "quantity" },
        message: "must have required property '" + "quantity" + "'",
      };
      if (vErrors === null) {
        vErrors = [err6];
      } else {
        vErrors.push(err6);
      }
      errors++;
    }
    if (data.unit === undefined) {
      const err7 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "unit" },
        message: "must have required property '" + "unit" + "'",
      };
      if (vErrors === null) {
        vErrors = [err7];
      } else {
        vErrors.push(err7);
      }
      errors++;
    }
    if (data.measurementQuality === undefined) {
      const err8 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "measurementQuality" },
        message: "must have required property '" + "measurementQuality" + "'",
      };
      if (vErrors === null) {
        vErrors = [err8];
      } else {
        vErrors.push(err8);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!func1.call(schema102.properties, key0)) {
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
    if (data.usageId !== undefined) {
      let data0 = data.usageId;
      if (typeof data0 === "string") {
        if (!pattern4.test(data0)) {
          const err10 = {
            instancePath: instancePath + "/usageId",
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
          instancePath: instancePath + "/usageId",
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
    if (data.projectId !== undefined) {
      let data1 = data.projectId;
      if (typeof data1 === "string") {
        if (!pattern4.test(data1)) {
          const err12 = {
            instancePath: instancePath + "/projectId",
            schemaPath: "urn:factory:common:ProjectId:1/pattern",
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
          instancePath: instancePath + "/projectId",
          schemaPath: "urn:factory:common:ProjectId:1/type",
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
    if (data.itemId !== undefined) {
      let data2 = data.itemId;
      if (typeof data2 === "string") {
        if (!pattern4.test(data2)) {
          const err14 = {
            instancePath: instancePath + "/itemId",
            schemaPath: "urn:factory:common:ItemId:1/pattern",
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
          instancePath: instancePath + "/itemId",
          schemaPath: "urn:factory:common:ItemId:1/type",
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
    if (data.runId !== undefined) {
      let data3 = data.runId;
      if (typeof data3 === "string") {
        if (!pattern4.test(data3)) {
          const err16 = {
            instancePath: instancePath + "/runId",
            schemaPath: "urn:factory:common:RunId:1/pattern",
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
          instancePath: instancePath + "/runId",
          schemaPath: "urn:factory:common:RunId:1/type",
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
    if (data.attemptId !== undefined) {
      let data4 = data.attemptId;
      if (typeof data4 === "string") {
        if (!pattern4.test(data4)) {
          const err18 = {
            instancePath: instancePath + "/attemptId",
            schemaPath: "urn:factory:common:AttemptId:1/pattern",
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
          instancePath: instancePath + "/attemptId",
          schemaPath: "urn:factory:common:AttemptId:1/type",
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
    if (data.providerAccountRef !== undefined) {
      let data5 = data.providerAccountRef;
      if (typeof data5 === "string") {
        if (!pattern4.test(data5)) {
          const err20 = {
            instancePath: instancePath + "/providerAccountRef",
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
          instancePath: instancePath + "/providerAccountRef",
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
    if (data.observationRef !== undefined) {
      let data6 = data.observationRef;
      if (typeof data6 === "string") {
        if (!pattern4.test(data6)) {
          const err22 = {
            instancePath: instancePath + "/observationRef",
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
          instancePath: instancePath + "/observationRef",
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
    if (data.quantity !== undefined) {
      let data7 = data.quantity;
      if (!(typeof data7 == "number" && !(data7 % 1) && !isNaN(data7) && isFinite(data7))) {
        const err24 = {
          instancePath: instancePath + "/quantity",
          schemaPath: "#/properties/quantity/type",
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
            instancePath: instancePath + "/quantity",
            schemaPath: "#/properties/quantity/maximum",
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
        if (data7 < 0 || isNaN(data7)) {
          const err26 = {
            instancePath: instancePath + "/quantity",
            schemaPath: "#/properties/quantity/minimum",
            keyword: "minimum",
            params: { comparison: ">=", limit: 0 },
            message: "must be >= 0",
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
    if (data.unit !== undefined) {
      let data8 = data.unit;
      if (typeof data8 === "string") {
        if (!pattern51.test(data8)) {
          const err27 = {
            instancePath: instancePath + "/unit",
            schemaPath: "#/properties/unit/pattern",
            keyword: "pattern",
            params: { pattern: "^[a-z][a-z0-9_]{0,63}$" },
            message: 'must match pattern "' + "^[a-z][a-z0-9_]{0,63}$" + '"',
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
          instancePath: instancePath + "/unit",
          schemaPath: "#/properties/unit/type",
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
    if (data.cost !== undefined) {
      let data9 = data.cost;
      if (data9 && typeof data9 == "object" && !Array.isArray(data9)) {
        if (data9.amount === undefined) {
          const err29 = {
            instancePath: instancePath + "/cost",
            schemaPath: "urn:factory:common:Money:1/required",
            keyword: "required",
            params: { missingProperty: "amount" },
            message: "must have required property '" + "amount" + "'",
          };
          if (vErrors === null) {
            vErrors = [err29];
          } else {
            vErrors.push(err29);
          }
          errors++;
        }
        if (data9.currency === undefined) {
          const err30 = {
            instancePath: instancePath + "/cost",
            schemaPath: "urn:factory:common:Money:1/required",
            keyword: "required",
            params: { missingProperty: "currency" },
            message: "must have required property '" + "currency" + "'",
          };
          if (vErrors === null) {
            vErrors = [err30];
          } else {
            vErrors.push(err30);
          }
          errors++;
        }
        for (const key1 in data9) {
          if (!(key1 === "amount" || key1 === "currency")) {
            const err31 = {
              instancePath: instancePath + "/cost",
              schemaPath: "urn:factory:common:Money:1/additionalProperties",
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
        if (data9.amount !== undefined) {
          let data10 = data9.amount;
          if (typeof data10 === "string") {
            if (!pattern78.test(data10)) {
              const err32 = {
                instancePath: instancePath + "/cost/amount",
                schemaPath: "urn:factory:common:Money:1/properties/amount/pattern",
                keyword: "pattern",
                params: { pattern: "^-?\\d+(\\.\\d+)?$" },
                message: 'must match pattern "' + "^-?\\d+(\\.\\d+)?$" + '"',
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
              instancePath: instancePath + "/cost/amount",
              schemaPath: "urn:factory:common:Money:1/properties/amount/type",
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
        if (data9.currency !== undefined) {
          let data11 = data9.currency;
          if (typeof data11 === "string") {
            if (func3(data11) < 1) {
              const err34 = {
                instancePath: instancePath + "/cost/currency",
                schemaPath: "urn:factory:common:Money:1/properties/currency/minLength",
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
              instancePath: instancePath + "/cost/currency",
              schemaPath: "urn:factory:common:Money:1/properties/currency/type",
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
          instancePath: instancePath + "/cost",
          schemaPath: "urn:factory:common:Money:1/type",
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
    if (data.measurementQuality !== undefined) {
      let data12 = data.measurementQuality;
      if (typeof data12 !== "string") {
        const err37 = {
          instancePath: instancePath + "/measurementQuality",
          schemaPath: "urn:factory:usage:MeasurementQuality:1/type",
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
      if (!(data12 === "measured" || data12 === "reported" || data12 === "estimated")) {
        const err38 = {
          instancePath: instancePath + "/measurementQuality",
          schemaPath: "urn:factory:usage:MeasurementQuality:1/enum",
          keyword: "enum",
          params: { allowedValues: schema44.enum },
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
    if (data.correctionOf !== undefined) {
      let data13 = data.correctionOf;
      if (typeof data13 === "string") {
        if (!pattern4.test(data13)) {
          const err39 = {
            instancePath: instancePath + "/correctionOf",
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
          instancePath: instancePath + "/correctionOf",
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
  validate53.errors = vErrors;
  return errors === 0;
}
validate53.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateUsageQuantity = validate48;
