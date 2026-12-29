import * as req0__ns from "../../src/formats.ts";

const req0 = typeof req0__ns.default === "function" ? req0__ns : (req0__ns.default ?? req0__ns);

import * as req1__ns from "ajv/dist/runtime/equal.js";

const req1 = typeof req1__ns.default === "function" ? req1__ns : (req1__ns.default ?? req1__ns);
("use strict");
export const validateQuarantineDisposition = validate20;
const schema31 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:remediation:QuarantineDisposition:1",
  title: "QuarantineDisposition",
  description:
    "Result of remediation.quarantine.v1: restricted to the states reachable by quarantine steps (quarantined, contained, or cleared_false_positive), never clean or any post-containment state.",
  type: "object",
  additionalProperties: false,
  required: ["remediationId", "state", "completedAt", "affectedRunIds", "remaining"],
  properties: {
    remediationId: { type: "string", format: "uuid" },
    state: { type: "string", enum: ["quarantined", "contained", "cleared_false_positive"] },
    completedAt: { $ref: "urn:factory:common:Instant:1" },
    affectedRunIds: {
      type: "array",
      uniqueItems: true,
      "x-factory-set": true,
      items: { $ref: "urn:factory:common:RunId:1" },
    },
    remaining: { type: "array", uniqueItems: true, "x-factory-set": true, items: { type: "string", format: "uuid" } },
  },
};
const schema32 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:Instant:1",
  title: "Instant",
  description:
    "A UTC instant in its one spelling, exactly what Date.prototype.toISOString produces. The wire form is this string, not the kernel Instant (epoch milliseconds).",
  type: "string",
  format: "date-time",
  pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$",
};
const schema33 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:RunId:1",
  title: "RunId",
  description: "One run of an assignment (kernel RunId).",
  type: "string",
  pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$",
  "x-factory-brand": "RunId",
};
const formats0 = req0.uuid;
const formats2 = req0["date-time"];
const pattern4 = new RegExp("^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$", "u");
const pattern5 = new RegExp("^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$", "u");
const func0 = req1.default;
function validate20(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:remediation:QuarantineDisposition:1" */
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
    if (data.remediationId === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "remediationId" },
        message: "must have required property '" + "remediationId" + "'",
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
    if (data.completedAt === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "completedAt" },
        message: "must have required property '" + "completedAt" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.affectedRunIds === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "affectedRunIds" },
        message: "must have required property '" + "affectedRunIds" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.remaining === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "remaining" },
        message: "must have required property '" + "remaining" + "'",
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
          key0 === "remediationId" ||
          key0 === "state" ||
          key0 === "completedAt" ||
          key0 === "affectedRunIds" ||
          key0 === "remaining"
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
    if (data.remediationId !== undefined) {
      let data0 = data.remediationId;
      if (typeof data0 === "string") {
        if (!formats0(data0)) {
          const err6 = {
            instancePath: instancePath + "/remediationId",
            schemaPath: "#/properties/remediationId/format",
            keyword: "format",
            params: { format: "uuid" },
            message: 'must match format "' + "uuid" + '"',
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
          instancePath: instancePath + "/remediationId",
          schemaPath: "#/properties/remediationId/type",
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
      let data1 = data.state;
      if (typeof data1 !== "string") {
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
      if (!(data1 === "quarantined" || data1 === "contained" || data1 === "cleared_false_positive")) {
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
    if (data.completedAt !== undefined) {
      let data2 = data.completedAt;
      if (typeof data2 === "string") {
        if (!pattern4.test(data2)) {
          const err10 = {
            instancePath: instancePath + "/completedAt",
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
        if (!formats2(data2)) {
          const err11 = {
            instancePath: instancePath + "/completedAt",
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
          instancePath: instancePath + "/completedAt",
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
    if (data.affectedRunIds !== undefined) {
      let data3 = data.affectedRunIds;
      if (Array.isArray(data3)) {
        const len0 = data3.length;
        for (let i0 = 0; i0 < len0; i0++) {
          let data4 = data3[i0];
          if (typeof data4 === "string") {
            if (!pattern5.test(data4)) {
              const err13 = {
                instancePath: instancePath + "/affectedRunIds/" + i0,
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
              instancePath: instancePath + "/affectedRunIds/" + i0,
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
        let i1 = data3.length;
        let j0;
        if (i1 > 1) {
          outer0: for (; i1--; ) {
            for (j0 = i1; j0--; ) {
              if (func0(data3[i1], data3[j0])) {
                const err15 = {
                  instancePath: instancePath + "/affectedRunIds",
                  schemaPath: "#/properties/affectedRunIds/uniqueItems",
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
          instancePath: instancePath + "/affectedRunIds",
          schemaPath: "#/properties/affectedRunIds/type",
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
    if (data.remaining !== undefined) {
      let data5 = data.remaining;
      if (Array.isArray(data5)) {
        const len1 = data5.length;
        for (let i2 = 0; i2 < len1; i2++) {
          let data6 = data5[i2];
          if (typeof data6 === "string") {
            if (!formats0(data6)) {
              const err17 = {
                instancePath: instancePath + "/remaining/" + i2,
                schemaPath: "#/properties/remaining/items/format",
                keyword: "format",
                params: { format: "uuid" },
                message: 'must match format "' + "uuid" + '"',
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
              instancePath: instancePath + "/remaining/" + i2,
              schemaPath: "#/properties/remaining/items/type",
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
        let i3 = data5.length;
        let j1;
        if (i3 > 1) {
          const indices0 = {};
          for (; i3--; ) {
            let item0 = data5[i3];
            if (typeof item0 !== "string") {
              continue;
            }
            if (typeof indices0[item0] == "number") {
              j1 = indices0[item0];
              const err19 = {
                instancePath: instancePath + "/remaining",
                schemaPath: "#/properties/remaining/uniqueItems",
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
              break;
            }
            indices0[item0] = i3;
          }
        }
      } else {
        const err20 = {
          instancePath: instancePath + "/remaining",
          schemaPath: "#/properties/remaining/type",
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
  validate20.errors = vErrors;
  return errors === 0;
}
validate20.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateQuarantineRequest = validate21;
const schema34 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:remediation:QuarantineRequest:1",
  title: "QuarantineRequest",
  description:
    "Input to remediation.quarantine.v1: detect a leaked secret and mark versioned targets or outside copies (at least one of the two lists must be non-empty), contain the incident once runs are fenced and the value is blocked outbound, or clear a false positive under an approved T2 owner approval with a reference to stored evidence.",
  type: "object",
  discriminator: { propertyName: "variant" },
  oneOf: [
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "projectId", "detectionId", "ruleId", "targets", "outsideCopies", "causation"],
      properties: {
        variant: { const: "detect" },
        projectId: { $ref: "urn:factory:common:ProjectId:1" },
        detectionId: { type: "string", format: "uuid" },
        ruleId: { $ref: "urn:factory:remediation:ScannerRuleId:1" },
        targets: {
          type: "array",
          uniqueItems: true,
          "x-factory-set": true,
          items: {
            type: "object",
            additionalProperties: false,
            required: ["kind", "id", "version"],
            properties: {
              kind: { type: "string", pattern: "^[a-z][a-z0-9_]{0,63}$" },
              id: { type: "string", format: "uuid" },
              version: { type: "string", pattern: "^[1-9][0-9]{0,18}$" },
            },
          },
        },
        outsideCopies: {
          type: "array",
          uniqueItems: true,
          "x-factory-set": true,
          items: { type: "string", pattern: "^([0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}|(?!0{32})[0-9a-f]{32})$" },
        },
        causation: { $ref: "urn:factory:common:Causation:1" },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "projectId", "detectionId", "causation"],
      properties: {
        variant: { const: "contain" },
        projectId: { $ref: "urn:factory:common:ProjectId:1" },
        detectionId: { type: "string", format: "uuid" },
        causation: { $ref: "urn:factory:common:Causation:1" },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "projectId", "detectionId", "approvalId", "reasonRef", "causation"],
      properties: {
        variant: { const: "clear" },
        projectId: { $ref: "urn:factory:common:ProjectId:1" },
        detectionId: { type: "string", format: "uuid" },
        approvalId: { type: "string", format: "uuid" },
        reasonRef: { type: "string", format: "uuid" },
        causation: { $ref: "urn:factory:common:Causation:1" },
      },
    },
  ],
};
const schema35 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:ProjectId:1",
  title: "ProjectId",
  description:
    "The project an object belongs to (kernel ProjectId). Every project record and every nested reference carries it.",
  type: "string",
  pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$",
  "x-factory-brand": "ProjectId",
};
const schema36 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:remediation:ScannerRuleId:1",
  title: "ScannerRuleId",
  $comment:
    'lifecycle: draft. Lists the factory\'s own scanner rules, every default rule id of the pinned gitleaks release, and "other" as a fallback so a detection is never dropped over an unlisted name.',
  description:
    'A registered secret scanner rule identifier, never a secret value or free text. A producer maps a rule name that is not in the list to "other" and records the detection all the same.',
  type: "string",
  enum: [
    "anthropic-oauth-token",
    "google-oauth-access-token",
    "google-oauth-refresh-token",
    "1password-secret-key",
    "1password-service-account-token",
    "adafruit-api-key",
    "adobe-client-id",
    "adobe-client-secret",
    "age-secret-key",
    "airtable-api-key",
    "airtable-personnal-access-token",
    "algolia-api-key",
    "alibaba-access-key-id",
    "alibaba-secret-key",
    "anthropic-admin-api-key",
    "anthropic-api-key",
    "artifactory-api-key",
    "artifactory-reference-token",
    "asana-client-id",
    "asana-client-secret",
    "atlassian-api-token",
    "authress-service-client-access-key",
    "aws-access-token",
    "aws-amazon-bedrock-api-key-long-lived",
    "aws-amazon-bedrock-api-key-short-lived",
    "azure-ad-client-secret",
    "beamer-api-token",
    "bitbucket-client-id",
    "bitbucket-client-secret",
    "bittrex-access-key",
    "bittrex-secret-key",
    "cisco-meraki-api-key",
    "clickhouse-cloud-api-secret-key",
    "clojars-api-token",
    "cloudflare-api-key",
    "cloudflare-global-api-key",
    "cloudflare-origin-ca-key",
    "codecov-access-token",
    "cohere-api-token",
    "coinbase-access-token",
    "confluent-access-token",
    "confluent-secret-key",
    "contentful-delivery-api-token",
    "curl-auth-header",
    "curl-auth-user",
    "databricks-api-token",
    "datadog-access-token",
    "defined-networking-api-token",
    "digitalocean-access-token",
    "digitalocean-pat",
    "digitalocean-refresh-token",
    "discord-api-token",
    "discord-client-id",
    "discord-client-secret",
    "doppler-api-token",
    "droneci-access-token",
    "dropbox-api-token",
    "dropbox-long-lived-api-token",
    "dropbox-short-lived-api-token",
    "duffel-api-token",
    "dynatrace-api-token",
    "easypost-api-token",
    "easypost-test-api-token",
    "etsy-access-token",
    "facebook-access-token",
    "facebook-page-access-token",
    "facebook-secret",
    "fastly-api-token",
    "finicity-api-token",
    "finicity-client-secret",
    "finnhub-access-token",
    "flickr-access-token",
    "flutterwave-encryption-key",
    "flutterwave-public-key",
    "flutterwave-secret-key",
    "flyio-access-token",
    "frameio-api-token",
    "freemius-secret-key",
    "freshbooks-access-token",
    "gcp-api-key",
    "generic-api-key",
    "github-app-token",
    "github-fine-grained-pat",
    "github-oauth",
    "github-pat",
    "github-refresh-token",
    "gitlab-cicd-job-token",
    "gitlab-deploy-token",
    "gitlab-feature-flag-client-token",
    "gitlab-feed-token",
    "gitlab-incoming-mail-token",
    "gitlab-kubernetes-agent-token",
    "gitlab-oauth-app-secret",
    "gitlab-pat",
    "gitlab-pat-routable",
    "gitlab-ptt",
    "gitlab-rrt",
    "gitlab-runner-authentication-token",
    "gitlab-runner-authentication-token-routable",
    "gitlab-scim-token",
    "gitlab-session-cookie",
    "gitter-access-token",
    "gocardless-api-token",
    "grafana-api-key",
    "grafana-cloud-api-token",
    "grafana-service-account-token",
    "harness-api-key",
    "hashicorp-tf-api-token",
    "hashicorp-tf-password",
    "heroku-api-key",
    "heroku-api-key-v2",
    "hubspot-api-key",
    "huggingface-access-token",
    "huggingface-organization-api-token",
    "infracost-api-token",
    "intercom-api-key",
    "intra42-client-secret",
    "jfrog-api-key",
    "jfrog-identity-token",
    "jwt",
    "jwt-base64",
    "kraken-access-token",
    "kubernetes-secret-yaml",
    "kucoin-access-token",
    "kucoin-secret-key",
    "launchdarkly-access-token",
    "linear-api-key",
    "linear-client-secret",
    "linkedin-client-id",
    "linkedin-client-secret",
    "lob-api-key",
    "lob-pub-api-key",
    "looker-client-id",
    "looker-client-secret",
    "mailchimp-api-key",
    "mailgun-private-api-token",
    "mailgun-pub-key",
    "mailgun-signing-key",
    "mapbox-api-token",
    "mattermost-access-token",
    "maxmind-license-key",
    "messagebird-api-token",
    "messagebird-client-id",
    "microsoft-teams-webhook",
    "netlify-access-token",
    "new-relic-browser-api-token",
    "new-relic-insert-key",
    "new-relic-user-api-id",
    "new-relic-user-api-key",
    "notion-api-token",
    "npm-access-token",
    "nuget-config-password",
    "nytimes-access-token",
    "octopus-deploy-api-key",
    "okta-access-token",
    "openai-api-key",
    "openshift-user-token",
    "perplexity-api-key",
    "pkcs12-file",
    "plaid-api-token",
    "plaid-client-id",
    "plaid-secret-key",
    "planetscale-api-token",
    "planetscale-oauth-token",
    "planetscale-password",
    "postman-api-token",
    "prefect-api-token",
    "private-key",
    "privateai-api-token",
    "pulumi-api-token",
    "pypi-upload-token",
    "rapidapi-access-token",
    "readme-api-token",
    "rubygems-api-token",
    "scalingo-api-token",
    "sendbird-access-id",
    "sendbird-access-token",
    "sendgrid-api-token",
    "sendinblue-api-token",
    "sentry-access-token",
    "sentry-org-token",
    "sentry-user-token",
    "settlemint-application-access-token",
    "settlemint-personal-access-token",
    "settlemint-service-access-token",
    "shippo-api-token",
    "shopify-access-token",
    "shopify-custom-access-token",
    "shopify-private-app-access-token",
    "shopify-shared-secret",
    "sidekiq-secret",
    "sidekiq-sensitive-url",
    "slack-app-token",
    "slack-bot-token",
    "slack-config-access-token",
    "slack-config-refresh-token",
    "slack-legacy-bot-token",
    "slack-legacy-token",
    "slack-legacy-workspace-token",
    "slack-user-token",
    "slack-webhook-url",
    "snyk-api-token",
    "sonar-api-token",
    "sourcegraph-access-token",
    "square-access-token",
    "squarespace-access-token",
    "stripe-access-token",
    "sumologic-access-id",
    "sumologic-access-token",
    "telegram-bot-api-token",
    "travisci-access-token",
    "twilio-api-key",
    "twitch-api-token",
    "twitter-access-secret",
    "twitter-access-token",
    "twitter-api-key",
    "twitter-api-secret",
    "twitter-bearer-token",
    "typeform-api-token",
    "vault-batch-token",
    "vault-service-token",
    "yandex-access-token",
    "yandex-api-key",
    "yandex-aws-access-token",
    "zendesk-secret-key",
    "other",
  ],
};
const pattern7 = new RegExp("^[a-z][a-z0-9_]{0,63}$", "u");
const pattern8 = new RegExp("^[1-9][0-9]{0,18}$", "u");
const pattern9 = new RegExp("^([0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}|(?!0{32})[0-9a-f]{32})$", "u");
const schema37 = {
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
const schema38 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:CommandId:1",
  title: "CommandId",
  description: "A command's identity (kernel CommandId).",
  type: "string",
  pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$",
  "x-factory-brand": "CommandId",
};
const schema39 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:Id:1",
  title: "Id",
  description:
    "An opaque identifier with no kernel brand. ASCII only, so a digest never depends on Unicode normalization.",
  type: "string",
  pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$",
};
function validate22(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:common:Causation:1" */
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
              if (!pattern5.test(data1)) {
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
              if (!pattern5.test(data2)) {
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
              if (!pattern5.test(data4)) {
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
              if (!pattern5.test(data5)) {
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
              if (!pattern5.test(data7)) {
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
              if (!pattern5.test(data8)) {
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
              if (!pattern5.test(data10)) {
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
              if (!pattern5.test(data11)) {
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
              if (!pattern5.test(data13)) {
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
  validate22.errors = vErrors;
  evaluated0.props = props0;
  return errors === 0;
}
validate22.evaluated = { dynamicProps: true, dynamicItems: false };
function validate21(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:remediation:QuarantineRequest:1" */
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
    const tag0 = data.variant;
    if (typeof tag0 == "string") {
      if (tag0 === "detect") {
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
          if (data.detectionId === undefined) {
            const err2 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "detectionId" },
              message: "must have required property '" + "detectionId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err2];
            } else {
              vErrors.push(err2);
            }
            errors++;
          }
          if (data.ruleId === undefined) {
            const err3 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "ruleId" },
              message: "must have required property '" + "ruleId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err3];
            } else {
              vErrors.push(err3);
            }
            errors++;
          }
          if (data.targets === undefined) {
            const err4 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "targets" },
              message: "must have required property '" + "targets" + "'",
            };
            if (vErrors === null) {
              vErrors = [err4];
            } else {
              vErrors.push(err4);
            }
            errors++;
          }
          if (data.outsideCopies === undefined) {
            const err5 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "outsideCopies" },
              message: "must have required property '" + "outsideCopies" + "'",
            };
            if (vErrors === null) {
              vErrors = [err5];
            } else {
              vErrors.push(err5);
            }
            errors++;
          }
          if (data.causation === undefined) {
            const err6 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "causation" },
              message: "must have required property '" + "causation" + "'",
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
                key0 === "variant" ||
                key0 === "projectId" ||
                key0 === "detectionId" ||
                key0 === "ruleId" ||
                key0 === "targets" ||
                key0 === "outsideCopies" ||
                key0 === "causation"
              )
            ) {
              const err7 = {
                instancePath,
                schemaPath: "#/oneOf/0/additionalProperties",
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
          if (data.variant !== undefined) {
            if ("detect" !== data.variant) {
              const err8 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/0/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "detect" },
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
          if (data.detectionId !== undefined) {
            let data2 = data.detectionId;
            if (typeof data2 === "string") {
              if (!formats0(data2)) {
                const err11 = {
                  instancePath: instancePath + "/detectionId",
                  schemaPath: "#/oneOf/0/properties/detectionId/format",
                  keyword: "format",
                  params: { format: "uuid" },
                  message: 'must match format "' + "uuid" + '"',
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
                instancePath: instancePath + "/detectionId",
                schemaPath: "#/oneOf/0/properties/detectionId/type",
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
          if (data.ruleId !== undefined) {
            let data3 = data.ruleId;
            if (typeof data3 !== "string") {
              const err13 = {
                instancePath: instancePath + "/ruleId",
                schemaPath: "urn:factory:remediation:ScannerRuleId:1/type",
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
            let valid5;
            valid5 = false;
            for (const v0 of schema36.enum) {
              if (func0(data3, v0)) {
                valid5 = true;
                break;
              }
            }
            if (!valid5) {
              const err14 = {
                instancePath: instancePath + "/ruleId",
                schemaPath: "urn:factory:remediation:ScannerRuleId:1/enum",
                keyword: "enum",
                params: { allowedValues: schema36.enum },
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
          if (data.targets !== undefined) {
            let data4 = data.targets;
            if (Array.isArray(data4)) {
              const len0 = data4.length;
              for (let i0 = 0; i0 < len0; i0++) {
                let data5 = data4[i0];
                if (data5 && typeof data5 == "object" && !Array.isArray(data5)) {
                  if (data5.kind === undefined) {
                    const err15 = {
                      instancePath: instancePath + "/targets/" + i0,
                      schemaPath: "#/oneOf/0/properties/targets/items/required",
                      keyword: "required",
                      params: { missingProperty: "kind" },
                      message: "must have required property '" + "kind" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err15];
                    } else {
                      vErrors.push(err15);
                    }
                    errors++;
                  }
                  if (data5.id === undefined) {
                    const err16 = {
                      instancePath: instancePath + "/targets/" + i0,
                      schemaPath: "#/oneOf/0/properties/targets/items/required",
                      keyword: "required",
                      params: { missingProperty: "id" },
                      message: "must have required property '" + "id" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err16];
                    } else {
                      vErrors.push(err16);
                    }
                    errors++;
                  }
                  if (data5.version === undefined) {
                    const err17 = {
                      instancePath: instancePath + "/targets/" + i0,
                      schemaPath: "#/oneOf/0/properties/targets/items/required",
                      keyword: "required",
                      params: { missingProperty: "version" },
                      message: "must have required property '" + "version" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err17];
                    } else {
                      vErrors.push(err17);
                    }
                    errors++;
                  }
                  for (const key1 in data5) {
                    if (!(key1 === "kind" || key1 === "id" || key1 === "version")) {
                      const err18 = {
                        instancePath: instancePath + "/targets/" + i0,
                        schemaPath: "#/oneOf/0/properties/targets/items/additionalProperties",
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
                  if (data5.kind !== undefined) {
                    let data6 = data5.kind;
                    if (typeof data6 === "string") {
                      if (!pattern7.test(data6)) {
                        const err19 = {
                          instancePath: instancePath + "/targets/" + i0 + "/kind",
                          schemaPath: "#/oneOf/0/properties/targets/items/properties/kind/pattern",
                          keyword: "pattern",
                          params: { pattern: "^[a-z][a-z0-9_]{0,63}$" },
                          message: 'must match pattern "' + "^[a-z][a-z0-9_]{0,63}$" + '"',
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
                        instancePath: instancePath + "/targets/" + i0 + "/kind",
                        schemaPath: "#/oneOf/0/properties/targets/items/properties/kind/type",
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
                  if (data5.id !== undefined) {
                    let data7 = data5.id;
                    if (typeof data7 === "string") {
                      if (!formats0(data7)) {
                        const err21 = {
                          instancePath: instancePath + "/targets/" + i0 + "/id",
                          schemaPath: "#/oneOf/0/properties/targets/items/properties/id/format",
                          keyword: "format",
                          params: { format: "uuid" },
                          message: 'must match format "' + "uuid" + '"',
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
                        instancePath: instancePath + "/targets/" + i0 + "/id",
                        schemaPath: "#/oneOf/0/properties/targets/items/properties/id/type",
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
                  if (data5.version !== undefined) {
                    let data8 = data5.version;
                    if (typeof data8 === "string") {
                      if (!pattern8.test(data8)) {
                        const err23 = {
                          instancePath: instancePath + "/targets/" + i0 + "/version",
                          schemaPath: "#/oneOf/0/properties/targets/items/properties/version/pattern",
                          keyword: "pattern",
                          params: { pattern: "^[1-9][0-9]{0,18}$" },
                          message: 'must match pattern "' + "^[1-9][0-9]{0,18}$" + '"',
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
                        instancePath: instancePath + "/targets/" + i0 + "/version",
                        schemaPath: "#/oneOf/0/properties/targets/items/properties/version/type",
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
                    instancePath: instancePath + "/targets/" + i0,
                    schemaPath: "#/oneOf/0/properties/targets/items/type",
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
              let i1 = data4.length;
              let j0;
              if (i1 > 1) {
                outer0: for (; i1--; ) {
                  for (j0 = i1; j0--; ) {
                    if (func0(data4[i1], data4[j0])) {
                      const err26 = {
                        instancePath: instancePath + "/targets",
                        schemaPath: "#/oneOf/0/properties/targets/uniqueItems",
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
                      break outer0;
                    }
                  }
                }
              }
            } else {
              const err27 = {
                instancePath: instancePath + "/targets",
                schemaPath: "#/oneOf/0/properties/targets/type",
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
          if (data.outsideCopies !== undefined) {
            let data9 = data.outsideCopies;
            if (Array.isArray(data9)) {
              const len1 = data9.length;
              for (let i2 = 0; i2 < len1; i2++) {
                let data10 = data9[i2];
                if (typeof data10 === "string") {
                  if (!pattern9.test(data10)) {
                    const err28 = {
                      instancePath: instancePath + "/outsideCopies/" + i2,
                      schemaPath: "#/oneOf/0/properties/outsideCopies/items/pattern",
                      keyword: "pattern",
                      params: { pattern: "^([0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}|(?!0{32})[0-9a-f]{32})$" },
                      message:
                        'must match pattern "' +
                        "^([0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}|(?!0{32})[0-9a-f]{32})$" +
                        '"',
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
                    instancePath: instancePath + "/outsideCopies/" + i2,
                    schemaPath: "#/oneOf/0/properties/outsideCopies/items/type",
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
              let i3 = data9.length;
              let j1;
              if (i3 > 1) {
                const indices0 = {};
                for (; i3--; ) {
                  let item0 = data9[i3];
                  if (typeof item0 !== "string") {
                    continue;
                  }
                  if (typeof indices0[item0] == "number") {
                    j1 = indices0[item0];
                    const err30 = {
                      instancePath: instancePath + "/outsideCopies",
                      schemaPath: "#/oneOf/0/properties/outsideCopies/uniqueItems",
                      keyword: "uniqueItems",
                      params: { i: i3, j: j1 },
                      message: "must NOT have duplicate items (items ## " + j1 + " and " + i3 + " are identical)",
                    };
                    if (vErrors === null) {
                      vErrors = [err30];
                    } else {
                      vErrors.push(err30);
                    }
                    errors++;
                    break;
                  }
                  indices0[item0] = i3;
                }
              }
            } else {
              const err31 = {
                instancePath: instancePath + "/outsideCopies",
                schemaPath: "#/oneOf/0/properties/outsideCopies/type",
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
          if (data.causation !== undefined) {
            if (
              !validate22(data.causation, {
                instancePath: instancePath + "/causation",
                parentData: data,
                parentDataProperty: "causation",
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate22.errors : vErrors.concat(validate22.errors);
              errors = vErrors.length;
            }
          }
        } else {
          const err32 = {
            instancePath,
            schemaPath: "#/oneOf/0/type",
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
        var props1 = true;
      } else if (tag0 === "contain") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.variant === undefined) {
            const err33 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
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
          if (data.projectId === undefined) {
            const err34 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "projectId" },
              message: "must have required property '" + "projectId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err34];
            } else {
              vErrors.push(err34);
            }
            errors++;
          }
          if (data.detectionId === undefined) {
            const err35 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "detectionId" },
              message: "must have required property '" + "detectionId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err35];
            } else {
              vErrors.push(err35);
            }
            errors++;
          }
          if (data.causation === undefined) {
            const err36 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "causation" },
              message: "must have required property '" + "causation" + "'",
            };
            if (vErrors === null) {
              vErrors = [err36];
            } else {
              vErrors.push(err36);
            }
            errors++;
          }
          for (const key2 in data) {
            if (!(key2 === "variant" || key2 === "projectId" || key2 === "detectionId" || key2 === "causation")) {
              const err37 = {
                instancePath,
                schemaPath: "#/oneOf/1/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key2 },
                message: "must NOT have additional properties",
              };
              if (vErrors === null) {
                vErrors = [err37];
              } else {
                vErrors.push(err37);
              }
              errors++;
            }
          }
          if (data.variant !== undefined) {
            if ("contain" !== data.variant) {
              const err38 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/1/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "contain" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err38];
              } else {
                vErrors.push(err38);
              }
              errors++;
            }
          }
          if (data.projectId !== undefined) {
            let data13 = data.projectId;
            if (typeof data13 === "string") {
              if (!pattern5.test(data13)) {
                const err39 = {
                  instancePath: instancePath + "/projectId",
                  schemaPath: "urn:factory:common:ProjectId:1/pattern",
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
                instancePath: instancePath + "/projectId",
                schemaPath: "urn:factory:common:ProjectId:1/type",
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
          if (data.detectionId !== undefined) {
            let data14 = data.detectionId;
            if (typeof data14 === "string") {
              if (!formats0(data14)) {
                const err41 = {
                  instancePath: instancePath + "/detectionId",
                  schemaPath: "#/oneOf/1/properties/detectionId/format",
                  keyword: "format",
                  params: { format: "uuid" },
                  message: 'must match format "' + "uuid" + '"',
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
                instancePath: instancePath + "/detectionId",
                schemaPath: "#/oneOf/1/properties/detectionId/type",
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
          if (data.causation !== undefined) {
            if (
              !validate22(data.causation, {
                instancePath: instancePath + "/causation",
                parentData: data,
                parentDataProperty: "causation",
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate22.errors : vErrors.concat(validate22.errors);
              errors = vErrors.length;
            }
          }
        } else {
          const err43 = {
            instancePath,
            schemaPath: "#/oneOf/1/type",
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
        if (props1 !== true) {
          props1 = true;
        }
      } else if (tag0 === "clear") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.variant === undefined) {
            const err44 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
              keyword: "required",
              params: { missingProperty: "variant" },
              message: "must have required property '" + "variant" + "'",
            };
            if (vErrors === null) {
              vErrors = [err44];
            } else {
              vErrors.push(err44);
            }
            errors++;
          }
          if (data.projectId === undefined) {
            const err45 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
              keyword: "required",
              params: { missingProperty: "projectId" },
              message: "must have required property '" + "projectId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err45];
            } else {
              vErrors.push(err45);
            }
            errors++;
          }
          if (data.detectionId === undefined) {
            const err46 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
              keyword: "required",
              params: { missingProperty: "detectionId" },
              message: "must have required property '" + "detectionId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err46];
            } else {
              vErrors.push(err46);
            }
            errors++;
          }
          if (data.approvalId === undefined) {
            const err47 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
              keyword: "required",
              params: { missingProperty: "approvalId" },
              message: "must have required property '" + "approvalId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err47];
            } else {
              vErrors.push(err47);
            }
            errors++;
          }
          if (data.reasonRef === undefined) {
            const err48 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
              keyword: "required",
              params: { missingProperty: "reasonRef" },
              message: "must have required property '" + "reasonRef" + "'",
            };
            if (vErrors === null) {
              vErrors = [err48];
            } else {
              vErrors.push(err48);
            }
            errors++;
          }
          if (data.causation === undefined) {
            const err49 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
              keyword: "required",
              params: { missingProperty: "causation" },
              message: "must have required property '" + "causation" + "'",
            };
            if (vErrors === null) {
              vErrors = [err49];
            } else {
              vErrors.push(err49);
            }
            errors++;
          }
          for (const key3 in data) {
            if (
              !(
                key3 === "variant" ||
                key3 === "projectId" ||
                key3 === "detectionId" ||
                key3 === "approvalId" ||
                key3 === "reasonRef" ||
                key3 === "causation"
              )
            ) {
              const err50 = {
                instancePath,
                schemaPath: "#/oneOf/2/additionalProperties",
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
          if (data.variant !== undefined) {
            if ("clear" !== data.variant) {
              const err51 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/2/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "clear" },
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
          if (data.projectId !== undefined) {
            let data17 = data.projectId;
            if (typeof data17 === "string") {
              if (!pattern5.test(data17)) {
                const err52 = {
                  instancePath: instancePath + "/projectId",
                  schemaPath: "urn:factory:common:ProjectId:1/pattern",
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
                instancePath: instancePath + "/projectId",
                schemaPath: "urn:factory:common:ProjectId:1/type",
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
          if (data.detectionId !== undefined) {
            let data18 = data.detectionId;
            if (typeof data18 === "string") {
              if (!formats0(data18)) {
                const err54 = {
                  instancePath: instancePath + "/detectionId",
                  schemaPath: "#/oneOf/2/properties/detectionId/format",
                  keyword: "format",
                  params: { format: "uuid" },
                  message: 'must match format "' + "uuid" + '"',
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
                instancePath: instancePath + "/detectionId",
                schemaPath: "#/oneOf/2/properties/detectionId/type",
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
          if (data.approvalId !== undefined) {
            let data19 = data.approvalId;
            if (typeof data19 === "string") {
              if (!formats0(data19)) {
                const err56 = {
                  instancePath: instancePath + "/approvalId",
                  schemaPath: "#/oneOf/2/properties/approvalId/format",
                  keyword: "format",
                  params: { format: "uuid" },
                  message: 'must match format "' + "uuid" + '"',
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
                instancePath: instancePath + "/approvalId",
                schemaPath: "#/oneOf/2/properties/approvalId/type",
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
          if (data.reasonRef !== undefined) {
            let data20 = data.reasonRef;
            if (typeof data20 === "string") {
              if (!formats0(data20)) {
                const err58 = {
                  instancePath: instancePath + "/reasonRef",
                  schemaPath: "#/oneOf/2/properties/reasonRef/format",
                  keyword: "format",
                  params: { format: "uuid" },
                  message: 'must match format "' + "uuid" + '"',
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
                instancePath: instancePath + "/reasonRef",
                schemaPath: "#/oneOf/2/properties/reasonRef/type",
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
          if (data.causation !== undefined) {
            if (
              !validate22(data.causation, {
                instancePath: instancePath + "/causation",
                parentData: data,
                parentDataProperty: "causation",
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate22.errors : vErrors.concat(validate22.errors);
              errors = vErrors.length;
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
        if (props1 !== true) {
          props1 = true;
        }
      } else {
        const err61 = {
          instancePath,
          schemaPath: "#/discriminator",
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
        instancePath,
        schemaPath: "#/discriminator",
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
  validate21.errors = vErrors;
  evaluated0.props = props1;
  return errors === 0;
}
validate21.evaluated = { dynamicProps: true, dynamicItems: false };
export const validateRebuildDerivedDisposition = validate26;
const schema49 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:remediation:RebuildDerivedDisposition:1",
  title: "RebuildDerivedDisposition",
  description:
    "Result of remediation.rebuildDerived.v1: restricted to derived_rebuilt or closed, the only remediation step that may conclude an incident.",
  type: "object",
  additionalProperties: false,
  required: ["remediationId", "state", "completedAt", "affectedRunIds", "remaining"],
  properties: {
    remediationId: { type: "string", format: "uuid" },
    state: { type: "string", enum: ["derived_rebuilt", "closed"] },
    completedAt: { $ref: "urn:factory:common:Instant:1" },
    affectedRunIds: {
      type: "array",
      uniqueItems: true,
      "x-factory-set": true,
      items: { $ref: "urn:factory:common:RunId:1" },
    },
    remaining: {
      type: "array",
      maxItems: 0,
      uniqueItems: true,
      "x-factory-set": true,
      items: { type: "string", format: "uuid" },
    },
    rotation: { type: "string", enum: ["verified"] },
  },
};
function validate26(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:remediation:RebuildDerivedDisposition:1" */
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
    if (data.remediationId === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "remediationId" },
        message: "must have required property '" + "remediationId" + "'",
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
    if (data.completedAt === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "completedAt" },
        message: "must have required property '" + "completedAt" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.affectedRunIds === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "affectedRunIds" },
        message: "must have required property '" + "affectedRunIds" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.remaining === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "remaining" },
        message: "must have required property '" + "remaining" + "'",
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
          key0 === "remediationId" ||
          key0 === "state" ||
          key0 === "completedAt" ||
          key0 === "affectedRunIds" ||
          key0 === "remaining" ||
          key0 === "rotation"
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
    if (data.remediationId !== undefined) {
      let data0 = data.remediationId;
      if (typeof data0 === "string") {
        if (!formats0(data0)) {
          const err6 = {
            instancePath: instancePath + "/remediationId",
            schemaPath: "#/properties/remediationId/format",
            keyword: "format",
            params: { format: "uuid" },
            message: 'must match format "' + "uuid" + '"',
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
          instancePath: instancePath + "/remediationId",
          schemaPath: "#/properties/remediationId/type",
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
      let data1 = data.state;
      if (typeof data1 !== "string") {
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
      if (!(data1 === "derived_rebuilt" || data1 === "closed")) {
        const err9 = {
          instancePath: instancePath + "/state",
          schemaPath: "#/properties/state/enum",
          keyword: "enum",
          params: { allowedValues: schema49.properties.state.enum },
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
    if (data.completedAt !== undefined) {
      let data2 = data.completedAt;
      if (typeof data2 === "string") {
        if (!pattern4.test(data2)) {
          const err10 = {
            instancePath: instancePath + "/completedAt",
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
        if (!formats2(data2)) {
          const err11 = {
            instancePath: instancePath + "/completedAt",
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
          instancePath: instancePath + "/completedAt",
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
    if (data.affectedRunIds !== undefined) {
      let data3 = data.affectedRunIds;
      if (Array.isArray(data3)) {
        const len0 = data3.length;
        for (let i0 = 0; i0 < len0; i0++) {
          let data4 = data3[i0];
          if (typeof data4 === "string") {
            if (!pattern5.test(data4)) {
              const err13 = {
                instancePath: instancePath + "/affectedRunIds/" + i0,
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
              instancePath: instancePath + "/affectedRunIds/" + i0,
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
        let i1 = data3.length;
        let j0;
        if (i1 > 1) {
          outer0: for (; i1--; ) {
            for (j0 = i1; j0--; ) {
              if (func0(data3[i1], data3[j0])) {
                const err15 = {
                  instancePath: instancePath + "/affectedRunIds",
                  schemaPath: "#/properties/affectedRunIds/uniqueItems",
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
          instancePath: instancePath + "/affectedRunIds",
          schemaPath: "#/properties/affectedRunIds/type",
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
    if (data.remaining !== undefined) {
      let data5 = data.remaining;
      if (Array.isArray(data5)) {
        if (data5.length > 0) {
          const err17 = {
            instancePath: instancePath + "/remaining",
            schemaPath: "#/properties/remaining/maxItems",
            keyword: "maxItems",
            params: { limit: 0 },
            message: "must NOT have more than 0 items",
          };
          if (vErrors === null) {
            vErrors = [err17];
          } else {
            vErrors.push(err17);
          }
          errors++;
        }
        const len1 = data5.length;
        for (let i2 = 0; i2 < len1; i2++) {
          let data6 = data5[i2];
          if (typeof data6 === "string") {
            if (!formats0(data6)) {
              const err18 = {
                instancePath: instancePath + "/remaining/" + i2,
                schemaPath: "#/properties/remaining/items/format",
                keyword: "format",
                params: { format: "uuid" },
                message: 'must match format "' + "uuid" + '"',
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
              instancePath: instancePath + "/remaining/" + i2,
              schemaPath: "#/properties/remaining/items/type",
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
        let i3 = data5.length;
        let j1;
        if (i3 > 1) {
          const indices0 = {};
          for (; i3--; ) {
            let item0 = data5[i3];
            if (typeof item0 !== "string") {
              continue;
            }
            if (typeof indices0[item0] == "number") {
              j1 = indices0[item0];
              const err20 = {
                instancePath: instancePath + "/remaining",
                schemaPath: "#/properties/remaining/uniqueItems",
                keyword: "uniqueItems",
                params: { i: i3, j: j1 },
                message: "must NOT have duplicate items (items ## " + j1 + " and " + i3 + " are identical)",
              };
              if (vErrors === null) {
                vErrors = [err20];
              } else {
                vErrors.push(err20);
              }
              errors++;
              break;
            }
            indices0[item0] = i3;
          }
        }
      } else {
        const err21 = {
          instancePath: instancePath + "/remaining",
          schemaPath: "#/properties/remaining/type",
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
    if (data.rotation !== undefined) {
      let data7 = data.rotation;
      if (typeof data7 !== "string") {
        const err22 = {
          instancePath: instancePath + "/rotation",
          schemaPath: "#/properties/rotation/type",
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
      if (!(data7 === "verified")) {
        const err23 = {
          instancePath: instancePath + "/rotation",
          schemaPath: "#/properties/rotation/enum",
          keyword: "enum",
          params: { allowedValues: schema49.properties.rotation.enum },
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
  validate26.errors = vErrors;
  return errors === 0;
}
validate26.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateRebuildDerivedRequest = validate27;
const schema52 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:remediation:RebuildDerivedRequest:1",
  title: "RebuildDerivedRequest",
  $comment: "lifecycle: draft. The owning feature sets the final fields before it moves to published.",
  description:
    "Input to remediation.rebuildDerived.v1: rebuild derived summaries and indexes after quarantine or redaction.",
  type: "object",
  additionalProperties: false,
  required: ["projectId", "scopeRef", "causation"],
  properties: {
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    scopeRef: { type: "string", format: "uuid" },
    causation: { $ref: "urn:factory:common:Causation:1" },
  },
};
function validate27(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:remediation:RebuildDerivedRequest:1" */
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
    if (data.scopeRef === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "scopeRef" },
        message: "must have required property '" + "scopeRef" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.causation === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "causation" },
        message: "must have required property '" + "causation" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "projectId" || key0 === "scopeRef" || key0 === "causation")) {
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
    if (data.scopeRef !== undefined) {
      let data1 = data.scopeRef;
      if (typeof data1 === "string") {
        if (!formats0(data1)) {
          const err6 = {
            instancePath: instancePath + "/scopeRef",
            schemaPath: "#/properties/scopeRef/format",
            keyword: "format",
            params: { format: "uuid" },
            message: 'must match format "' + "uuid" + '"',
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
          instancePath: instancePath + "/scopeRef",
          schemaPath: "#/properties/scopeRef/type",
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
    if (data.causation !== undefined) {
      if (
        !validate22(data.causation, {
          instancePath: instancePath + "/causation",
          parentData: data,
          parentDataProperty: "causation",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate22.errors : vErrors.concat(validate22.errors);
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
  validate27.errors = vErrors;
  return errors === 0;
}
validate27.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateRemediationDisposition = validate29;
const schema54 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:remediation:RemediationDisposition:1",
  title: "RemediationDisposition",
  description:
    "Result of a remediation activity: the remediation record ID, current secret remediation state, completion timestamp, affected run IDs, ledger entries still to tombstone, and optional rotation check outcome.",
  type: "object",
  additionalProperties: false,
  required: ["remediationId", "state", "completedAt", "affectedRunIds", "remaining"],
  properties: {
    remediationId: { type: "string", format: "uuid" },
    state: {
      type: "string",
      enum: [
        "clean",
        "quarantined",
        "contained",
        "rotated_verified",
        "tombstoned",
        "nothing_to_tombstone",
        "derived_rebuilt",
        "closed",
        "cleared_false_positive",
      ],
    },
    completedAt: { $ref: "urn:factory:common:Instant:1" },
    affectedRunIds: {
      type: "array",
      uniqueItems: true,
      "x-factory-set": true,
      items: { $ref: "urn:factory:common:RunId:1" },
    },
    remaining: { type: "array", uniqueItems: true, "x-factory-set": true, items: { type: "string", format: "uuid" } },
    rotation: { type: "string", enum: ["verified", "still_active"] },
  },
};
function validate29(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:remediation:RemediationDisposition:1" */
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
    if (data.remediationId === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "remediationId" },
        message: "must have required property '" + "remediationId" + "'",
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
    if (data.completedAt === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "completedAt" },
        message: "must have required property '" + "completedAt" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.affectedRunIds === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "affectedRunIds" },
        message: "must have required property '" + "affectedRunIds" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.remaining === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "remaining" },
        message: "must have required property '" + "remaining" + "'",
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
          key0 === "remediationId" ||
          key0 === "state" ||
          key0 === "completedAt" ||
          key0 === "affectedRunIds" ||
          key0 === "remaining" ||
          key0 === "rotation"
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
    if (data.remediationId !== undefined) {
      let data0 = data.remediationId;
      if (typeof data0 === "string") {
        if (!formats0(data0)) {
          const err6 = {
            instancePath: instancePath + "/remediationId",
            schemaPath: "#/properties/remediationId/format",
            keyword: "format",
            params: { format: "uuid" },
            message: 'must match format "' + "uuid" + '"',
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
          instancePath: instancePath + "/remediationId",
          schemaPath: "#/properties/remediationId/type",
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
      let data1 = data.state;
      if (typeof data1 !== "string") {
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
          data1 === "clean" ||
          data1 === "quarantined" ||
          data1 === "contained" ||
          data1 === "rotated_verified" ||
          data1 === "tombstoned" ||
          data1 === "nothing_to_tombstone" ||
          data1 === "derived_rebuilt" ||
          data1 === "closed" ||
          data1 === "cleared_false_positive"
        )
      ) {
        const err9 = {
          instancePath: instancePath + "/state",
          schemaPath: "#/properties/state/enum",
          keyword: "enum",
          params: { allowedValues: schema54.properties.state.enum },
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
    if (data.completedAt !== undefined) {
      let data2 = data.completedAt;
      if (typeof data2 === "string") {
        if (!pattern4.test(data2)) {
          const err10 = {
            instancePath: instancePath + "/completedAt",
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
        if (!formats2(data2)) {
          const err11 = {
            instancePath: instancePath + "/completedAt",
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
          instancePath: instancePath + "/completedAt",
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
    if (data.affectedRunIds !== undefined) {
      let data3 = data.affectedRunIds;
      if (Array.isArray(data3)) {
        const len0 = data3.length;
        for (let i0 = 0; i0 < len0; i0++) {
          let data4 = data3[i0];
          if (typeof data4 === "string") {
            if (!pattern5.test(data4)) {
              const err13 = {
                instancePath: instancePath + "/affectedRunIds/" + i0,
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
              instancePath: instancePath + "/affectedRunIds/" + i0,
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
        let i1 = data3.length;
        let j0;
        if (i1 > 1) {
          outer0: for (; i1--; ) {
            for (j0 = i1; j0--; ) {
              if (func0(data3[i1], data3[j0])) {
                const err15 = {
                  instancePath: instancePath + "/affectedRunIds",
                  schemaPath: "#/properties/affectedRunIds/uniqueItems",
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
          instancePath: instancePath + "/affectedRunIds",
          schemaPath: "#/properties/affectedRunIds/type",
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
    if (data.remaining !== undefined) {
      let data5 = data.remaining;
      if (Array.isArray(data5)) {
        const len1 = data5.length;
        for (let i2 = 0; i2 < len1; i2++) {
          let data6 = data5[i2];
          if (typeof data6 === "string") {
            if (!formats0(data6)) {
              const err17 = {
                instancePath: instancePath + "/remaining/" + i2,
                schemaPath: "#/properties/remaining/items/format",
                keyword: "format",
                params: { format: "uuid" },
                message: 'must match format "' + "uuid" + '"',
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
              instancePath: instancePath + "/remaining/" + i2,
              schemaPath: "#/properties/remaining/items/type",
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
        let i3 = data5.length;
        let j1;
        if (i3 > 1) {
          const indices0 = {};
          for (; i3--; ) {
            let item0 = data5[i3];
            if (typeof item0 !== "string") {
              continue;
            }
            if (typeof indices0[item0] == "number") {
              j1 = indices0[item0];
              const err19 = {
                instancePath: instancePath + "/remaining",
                schemaPath: "#/properties/remaining/uniqueItems",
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
              break;
            }
            indices0[item0] = i3;
          }
        }
      } else {
        const err20 = {
          instancePath: instancePath + "/remaining",
          schemaPath: "#/properties/remaining/type",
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
    if (data.rotation !== undefined) {
      let data7 = data.rotation;
      if (typeof data7 !== "string") {
        const err21 = {
          instancePath: instancePath + "/rotation",
          schemaPath: "#/properties/rotation/type",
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
      if (!(data7 === "verified" || data7 === "still_active")) {
        const err22 = {
          instancePath: instancePath + "/rotation",
          schemaPath: "#/properties/rotation/enum",
          keyword: "enum",
          params: { allowedValues: schema54.properties.rotation.enum },
          message: "must be equal to one of the allowed values",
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
  validate29.errors = vErrors;
  return errors === 0;
}
validate29.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateRotationVerificationDisposition = validate30;
const schema57 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:remediation:RotationVerificationDisposition:1",
  title: "RotationVerificationDisposition",
  description:
    "Result of remediation.verifyRotation.v1: restricted to the two outcomes of rotation verification (contained with still_active, or rotated_verified with verified), never a later remediation state such as tombstoned or closed.",
  type: "object",
  additionalProperties: false,
  required: ["remediationId", "state", "completedAt", "affectedRunIds", "remaining", "rotation"],
  properties: {
    remediationId: { type: "string", format: "uuid" },
    state: { type: "string", enum: ["contained", "rotated_verified"] },
    completedAt: { $ref: "urn:factory:common:Instant:1" },
    affectedRunIds: {
      type: "array",
      uniqueItems: true,
      "x-factory-set": true,
      items: { $ref: "urn:factory:common:RunId:1" },
    },
    remaining: { type: "array", uniqueItems: true, "x-factory-set": true, items: { type: "string", format: "uuid" } },
    rotation: { type: "string", enum: ["verified", "still_active"] },
  },
};
function validate30(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:remediation:RotationVerificationDisposition:1" */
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
    if (data.remediationId === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "remediationId" },
        message: "must have required property '" + "remediationId" + "'",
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
    if (data.completedAt === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "completedAt" },
        message: "must have required property '" + "completedAt" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.affectedRunIds === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "affectedRunIds" },
        message: "must have required property '" + "affectedRunIds" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.remaining === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "remaining" },
        message: "must have required property '" + "remaining" + "'",
      };
      if (vErrors === null) {
        vErrors = [err4];
      } else {
        vErrors.push(err4);
      }
      errors++;
    }
    if (data.rotation === undefined) {
      const err5 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "rotation" },
        message: "must have required property '" + "rotation" + "'",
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
          key0 === "remediationId" ||
          key0 === "state" ||
          key0 === "completedAt" ||
          key0 === "affectedRunIds" ||
          key0 === "remaining" ||
          key0 === "rotation"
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
    if (data.remediationId !== undefined) {
      let data0 = data.remediationId;
      if (typeof data0 === "string") {
        if (!formats0(data0)) {
          const err7 = {
            instancePath: instancePath + "/remediationId",
            schemaPath: "#/properties/remediationId/format",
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
          instancePath: instancePath + "/remediationId",
          schemaPath: "#/properties/remediationId/type",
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
      let data1 = data.state;
      if (typeof data1 !== "string") {
        const err9 = {
          instancePath: instancePath + "/state",
          schemaPath: "#/properties/state/type",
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
      if (!(data1 === "contained" || data1 === "rotated_verified")) {
        const err10 = {
          instancePath: instancePath + "/state",
          schemaPath: "#/properties/state/enum",
          keyword: "enum",
          params: { allowedValues: schema57.properties.state.enum },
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
    if (data.completedAt !== undefined) {
      let data2 = data.completedAt;
      if (typeof data2 === "string") {
        if (!pattern4.test(data2)) {
          const err11 = {
            instancePath: instancePath + "/completedAt",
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
        if (!formats2(data2)) {
          const err12 = {
            instancePath: instancePath + "/completedAt",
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
          instancePath: instancePath + "/completedAt",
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
    if (data.affectedRunIds !== undefined) {
      let data3 = data.affectedRunIds;
      if (Array.isArray(data3)) {
        const len0 = data3.length;
        for (let i0 = 0; i0 < len0; i0++) {
          let data4 = data3[i0];
          if (typeof data4 === "string") {
            if (!pattern5.test(data4)) {
              const err14 = {
                instancePath: instancePath + "/affectedRunIds/" + i0,
                schemaPath: "urn:factory:common:RunId:1/pattern",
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
              instancePath: instancePath + "/affectedRunIds/" + i0,
              schemaPath: "urn:factory:common:RunId:1/type",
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
        let i1 = data3.length;
        let j0;
        if (i1 > 1) {
          outer0: for (; i1--; ) {
            for (j0 = i1; j0--; ) {
              if (func0(data3[i1], data3[j0])) {
                const err16 = {
                  instancePath: instancePath + "/affectedRunIds",
                  schemaPath: "#/properties/affectedRunIds/uniqueItems",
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
                break outer0;
              }
            }
          }
        }
      } else {
        const err17 = {
          instancePath: instancePath + "/affectedRunIds",
          schemaPath: "#/properties/affectedRunIds/type",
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
    if (data.remaining !== undefined) {
      let data5 = data.remaining;
      if (Array.isArray(data5)) {
        const len1 = data5.length;
        for (let i2 = 0; i2 < len1; i2++) {
          let data6 = data5[i2];
          if (typeof data6 === "string") {
            if (!formats0(data6)) {
              const err18 = {
                instancePath: instancePath + "/remaining/" + i2,
                schemaPath: "#/properties/remaining/items/format",
                keyword: "format",
                params: { format: "uuid" },
                message: 'must match format "' + "uuid" + '"',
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
              instancePath: instancePath + "/remaining/" + i2,
              schemaPath: "#/properties/remaining/items/type",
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
        let i3 = data5.length;
        let j1;
        if (i3 > 1) {
          const indices0 = {};
          for (; i3--; ) {
            let item0 = data5[i3];
            if (typeof item0 !== "string") {
              continue;
            }
            if (typeof indices0[item0] == "number") {
              j1 = indices0[item0];
              const err20 = {
                instancePath: instancePath + "/remaining",
                schemaPath: "#/properties/remaining/uniqueItems",
                keyword: "uniqueItems",
                params: { i: i3, j: j1 },
                message: "must NOT have duplicate items (items ## " + j1 + " and " + i3 + " are identical)",
              };
              if (vErrors === null) {
                vErrors = [err20];
              } else {
                vErrors.push(err20);
              }
              errors++;
              break;
            }
            indices0[item0] = i3;
          }
        }
      } else {
        const err21 = {
          instancePath: instancePath + "/remaining",
          schemaPath: "#/properties/remaining/type",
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
    if (data.rotation !== undefined) {
      let data7 = data.rotation;
      if (typeof data7 !== "string") {
        const err22 = {
          instancePath: instancePath + "/rotation",
          schemaPath: "#/properties/rotation/type",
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
      if (!(data7 === "verified" || data7 === "still_active")) {
        const err23 = {
          instancePath: instancePath + "/rotation",
          schemaPath: "#/properties/rotation/enum",
          keyword: "enum",
          params: { allowedValues: schema57.properties.rotation.enum },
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
  validate30.errors = vErrors;
  return errors === 0;
}
validate30.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateRotationVerificationRequest = validate31;
const schema60 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:remediation:RotationVerificationRequest:1",
  title: "RotationVerificationRequest",
  description:
    "Input to remediation.verifyRotation.v1: verify that a credential rotation human step completed and the leaked value is no longer active.",
  type: "object",
  additionalProperties: false,
  required: ["projectId", "detectionId", "humanStepId", "causation"],
  properties: {
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    detectionId: { type: "string", format: "uuid" },
    humanStepId: { type: "string", format: "uuid" },
    causation: { $ref: "urn:factory:common:Causation:1" },
  },
};
function validate31(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:remediation:RotationVerificationRequest:1" */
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
    if (data.detectionId === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "detectionId" },
        message: "must have required property '" + "detectionId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.humanStepId === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "humanStepId" },
        message: "must have required property '" + "humanStepId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.causation === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "causation" },
        message: "must have required property '" + "causation" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "projectId" || key0 === "detectionId" || key0 === "humanStepId" || key0 === "causation")) {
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
    if (data.detectionId !== undefined) {
      let data1 = data.detectionId;
      if (typeof data1 === "string") {
        if (!formats0(data1)) {
          const err7 = {
            instancePath: instancePath + "/detectionId",
            schemaPath: "#/properties/detectionId/format",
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
          instancePath: instancePath + "/detectionId",
          schemaPath: "#/properties/detectionId/type",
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
    if (data.humanStepId !== undefined) {
      let data2 = data.humanStepId;
      if (typeof data2 === "string") {
        if (!formats0(data2)) {
          const err9 = {
            instancePath: instancePath + "/humanStepId",
            schemaPath: "#/properties/humanStepId/format",
            keyword: "format",
            params: { format: "uuid" },
            message: 'must match format "' + "uuid" + '"',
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
          instancePath: instancePath + "/humanStepId",
          schemaPath: "#/properties/humanStepId/type",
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
    if (data.causation !== undefined) {
      if (
        !validate22(data.causation, {
          instancePath: instancePath + "/causation",
          parentData: data,
          parentDataProperty: "causation",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate22.errors : vErrors.concat(validate22.errors);
        errors = vErrors.length;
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
  validate31.errors = vErrors;
  return errors === 0;
}
validate31.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateScannerRuleId = validate33;
function validate33(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:remediation:ScannerRuleId:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate33.evaluated;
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
  let valid0;
  valid0 = false;
  for (const v0 of schema36.enum) {
    if (func0(data, v0)) {
      valid0 = true;
      break;
    }
  }
  if (!valid0) {
    const err1 = {
      instancePath,
      schemaPath: "#/enum",
      keyword: "enum",
      params: { allowedValues: schema36.enum },
      message: "must be equal to one of the allowed values",
    };
    if (vErrors === null) {
      vErrors = [err1];
    } else {
      vErrors.push(err1);
    }
    errors++;
  }
  validate33.errors = vErrors;
  return errors === 0;
}
validate33.evaluated = { dynamicProps: false, dynamicItems: false };
export const validateSecretDetectedEvent = validate34;
const schema63 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:remediation:SecretDetectedEvent:1",
  title: "SecretDetectedEvent",
  description:
    "The payload of the remediation.secret_detected.v1 event: identifies a secret detection, its rule, and the number of marked targets, with no secret or record content.",
  type: "object",
  additionalProperties: false,
  required: ["detectionId", "ruleId", "targetCount"],
  properties: {
    detectionId: { type: "string", format: "uuid" },
    ruleId: { $ref: "urn:factory:remediation:ScannerRuleId:1" },
    targetCount: { type: "integer", minimum: 0, maximum: 9007199254740991 },
  },
};
function validate34(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:remediation:SecretDetectedEvent:1" */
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
    if (data.detectionId === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "detectionId" },
        message: "must have required property '" + "detectionId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.ruleId === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "ruleId" },
        message: "must have required property '" + "ruleId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.targetCount === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "targetCount" },
        message: "must have required property '" + "targetCount" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "detectionId" || key0 === "ruleId" || key0 === "targetCount")) {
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
    if (data.detectionId !== undefined) {
      let data0 = data.detectionId;
      if (typeof data0 === "string") {
        if (!formats0(data0)) {
          const err4 = {
            instancePath: instancePath + "/detectionId",
            schemaPath: "#/properties/detectionId/format",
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
          instancePath: instancePath + "/detectionId",
          schemaPath: "#/properties/detectionId/type",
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
    if (data.ruleId !== undefined) {
      let data1 = data.ruleId;
      if (typeof data1 !== "string") {
        const err6 = {
          instancePath: instancePath + "/ruleId",
          schemaPath: "urn:factory:remediation:ScannerRuleId:1/type",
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
      let valid2;
      valid2 = false;
      for (const v0 of schema36.enum) {
        if (func0(data1, v0)) {
          valid2 = true;
          break;
        }
      }
      if (!valid2) {
        const err7 = {
          instancePath: instancePath + "/ruleId",
          schemaPath: "urn:factory:remediation:ScannerRuleId:1/enum",
          keyword: "enum",
          params: { allowedValues: schema36.enum },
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
    if (data.targetCount !== undefined) {
      let data2 = data.targetCount;
      if (!(typeof data2 == "number" && !(data2 % 1) && !isNaN(data2) && isFinite(data2))) {
        const err8 = {
          instancePath: instancePath + "/targetCount",
          schemaPath: "#/properties/targetCount/type",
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
            instancePath: instancePath + "/targetCount",
            schemaPath: "#/properties/targetCount/maximum",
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
            instancePath: instancePath + "/targetCount",
            schemaPath: "#/properties/targetCount/minimum",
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
  validate34.errors = vErrors;
  return errors === 0;
}
validate34.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateTombstoneDisposition = validate35;
const schema65 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:remediation:TombstoneDisposition:1",
  title: "TombstoneDisposition",
  description:
    "Result of remediation.tombstone.v1: restricted to rotated_verified (while ledger entries remain to tombstone) or tombstoned (once the last entry is tombstoned), never clean or closed.",
  type: "object",
  additionalProperties: false,
  required: ["remediationId", "state", "completedAt", "affectedRunIds", "remaining"],
  properties: {
    remediationId: { type: "string", format: "uuid" },
    state: { type: "string", enum: ["rotated_verified", "tombstoned"] },
    completedAt: { $ref: "urn:factory:common:Instant:1" },
    affectedRunIds: {
      type: "array",
      uniqueItems: true,
      "x-factory-set": true,
      items: { $ref: "urn:factory:common:RunId:1" },
    },
    remaining: { type: "array", uniqueItems: true, "x-factory-set": true, items: { type: "string", format: "uuid" } },
    rotation: { type: "string", enum: ["verified"] },
  },
};
function validate35(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:remediation:TombstoneDisposition:1" */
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
    if (data.remediationId === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "remediationId" },
        message: "must have required property '" + "remediationId" + "'",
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
    if (data.completedAt === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "completedAt" },
        message: "must have required property '" + "completedAt" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.affectedRunIds === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "affectedRunIds" },
        message: "must have required property '" + "affectedRunIds" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.remaining === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "remaining" },
        message: "must have required property '" + "remaining" + "'",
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
          key0 === "remediationId" ||
          key0 === "state" ||
          key0 === "completedAt" ||
          key0 === "affectedRunIds" ||
          key0 === "remaining" ||
          key0 === "rotation"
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
    if (data.remediationId !== undefined) {
      let data0 = data.remediationId;
      if (typeof data0 === "string") {
        if (!formats0(data0)) {
          const err6 = {
            instancePath: instancePath + "/remediationId",
            schemaPath: "#/properties/remediationId/format",
            keyword: "format",
            params: { format: "uuid" },
            message: 'must match format "' + "uuid" + '"',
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
          instancePath: instancePath + "/remediationId",
          schemaPath: "#/properties/remediationId/type",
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
      let data1 = data.state;
      if (typeof data1 !== "string") {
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
      if (!(data1 === "rotated_verified" || data1 === "tombstoned")) {
        const err9 = {
          instancePath: instancePath + "/state",
          schemaPath: "#/properties/state/enum",
          keyword: "enum",
          params: { allowedValues: schema65.properties.state.enum },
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
    if (data.completedAt !== undefined) {
      let data2 = data.completedAt;
      if (typeof data2 === "string") {
        if (!pattern4.test(data2)) {
          const err10 = {
            instancePath: instancePath + "/completedAt",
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
        if (!formats2(data2)) {
          const err11 = {
            instancePath: instancePath + "/completedAt",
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
          instancePath: instancePath + "/completedAt",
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
    if (data.affectedRunIds !== undefined) {
      let data3 = data.affectedRunIds;
      if (Array.isArray(data3)) {
        const len0 = data3.length;
        for (let i0 = 0; i0 < len0; i0++) {
          let data4 = data3[i0];
          if (typeof data4 === "string") {
            if (!pattern5.test(data4)) {
              const err13 = {
                instancePath: instancePath + "/affectedRunIds/" + i0,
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
              instancePath: instancePath + "/affectedRunIds/" + i0,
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
        let i1 = data3.length;
        let j0;
        if (i1 > 1) {
          outer0: for (; i1--; ) {
            for (j0 = i1; j0--; ) {
              if (func0(data3[i1], data3[j0])) {
                const err15 = {
                  instancePath: instancePath + "/affectedRunIds",
                  schemaPath: "#/properties/affectedRunIds/uniqueItems",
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
          instancePath: instancePath + "/affectedRunIds",
          schemaPath: "#/properties/affectedRunIds/type",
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
    if (data.remaining !== undefined) {
      let data5 = data.remaining;
      if (Array.isArray(data5)) {
        const len1 = data5.length;
        for (let i2 = 0; i2 < len1; i2++) {
          let data6 = data5[i2];
          if (typeof data6 === "string") {
            if (!formats0(data6)) {
              const err17 = {
                instancePath: instancePath + "/remaining/" + i2,
                schemaPath: "#/properties/remaining/items/format",
                keyword: "format",
                params: { format: "uuid" },
                message: 'must match format "' + "uuid" + '"',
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
              instancePath: instancePath + "/remaining/" + i2,
              schemaPath: "#/properties/remaining/items/type",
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
        let i3 = data5.length;
        let j1;
        if (i3 > 1) {
          const indices0 = {};
          for (; i3--; ) {
            let item0 = data5[i3];
            if (typeof item0 !== "string") {
              continue;
            }
            if (typeof indices0[item0] == "number") {
              j1 = indices0[item0];
              const err19 = {
                instancePath: instancePath + "/remaining",
                schemaPath: "#/properties/remaining/uniqueItems",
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
              break;
            }
            indices0[item0] = i3;
          }
        }
      } else {
        const err20 = {
          instancePath: instancePath + "/remaining",
          schemaPath: "#/properties/remaining/type",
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
    if (data.rotation !== undefined) {
      let data7 = data.rotation;
      if (typeof data7 !== "string") {
        const err21 = {
          instancePath: instancePath + "/rotation",
          schemaPath: "#/properties/rotation/type",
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
      if (!(data7 === "verified")) {
        const err22 = {
          instancePath: instancePath + "/rotation",
          schemaPath: "#/properties/rotation/enum",
          keyword: "enum",
          params: { allowedValues: schema65.properties.rotation.enum },
          message: "must be equal to one of the allowed values",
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
  validate35.errors = vErrors;
  return errors === 0;
}
validate35.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateTombstoneRequest = validate36;
const schema68 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:remediation:TombstoneRequest:1",
  title: "TombstoneRequest",
  description: "Input to remediation.tombstone.v1: tombstone one quarantined ledger entry under its own T3 approval.",
  type: "object",
  additionalProperties: false,
  required: ["projectId", "detectionId", "entryId", "approvalId", "reasonCode", "causation"],
  properties: {
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    detectionId: { type: "string", format: "uuid" },
    entryId: { type: "string", format: "uuid" },
    approvalId: { type: "string", format: "uuid" },
    reasonCode: { type: "string", pattern: "^[a-z][a-z0-9_]{0,63}$" },
    causation: { $ref: "urn:factory:common:Causation:1" },
  },
};
function validate36(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:remediation:TombstoneRequest:1" */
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
    if (data.detectionId === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "detectionId" },
        message: "must have required property '" + "detectionId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.entryId === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "entryId" },
        message: "must have required property '" + "entryId" + "'",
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
    if (data.reasonCode === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "reasonCode" },
        message: "must have required property '" + "reasonCode" + "'",
      };
      if (vErrors === null) {
        vErrors = [err4];
      } else {
        vErrors.push(err4);
      }
      errors++;
    }
    if (data.causation === undefined) {
      const err5 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "causation" },
        message: "must have required property '" + "causation" + "'",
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
          key0 === "detectionId" ||
          key0 === "entryId" ||
          key0 === "approvalId" ||
          key0 === "reasonCode" ||
          key0 === "causation"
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
    if (data.detectionId !== undefined) {
      let data1 = data.detectionId;
      if (typeof data1 === "string") {
        if (!formats0(data1)) {
          const err9 = {
            instancePath: instancePath + "/detectionId",
            schemaPath: "#/properties/detectionId/format",
            keyword: "format",
            params: { format: "uuid" },
            message: 'must match format "' + "uuid" + '"',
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
          instancePath: instancePath + "/detectionId",
          schemaPath: "#/properties/detectionId/type",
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
    if (data.entryId !== undefined) {
      let data2 = data.entryId;
      if (typeof data2 === "string") {
        if (!formats0(data2)) {
          const err11 = {
            instancePath: instancePath + "/entryId",
            schemaPath: "#/properties/entryId/format",
            keyword: "format",
            params: { format: "uuid" },
            message: 'must match format "' + "uuid" + '"',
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
          instancePath: instancePath + "/entryId",
          schemaPath: "#/properties/entryId/type",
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
    if (data.approvalId !== undefined) {
      let data3 = data.approvalId;
      if (typeof data3 === "string") {
        if (!formats0(data3)) {
          const err13 = {
            instancePath: instancePath + "/approvalId",
            schemaPath: "#/properties/approvalId/format",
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
          instancePath: instancePath + "/approvalId",
          schemaPath: "#/properties/approvalId/type",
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
    if (data.reasonCode !== undefined) {
      let data4 = data.reasonCode;
      if (typeof data4 === "string") {
        if (!pattern7.test(data4)) {
          const err15 = {
            instancePath: instancePath + "/reasonCode",
            schemaPath: "#/properties/reasonCode/pattern",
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
          instancePath: instancePath + "/reasonCode",
          schemaPath: "#/properties/reasonCode/type",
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
    if (data.causation !== undefined) {
      if (
        !validate22(data.causation, {
          instancePath: instancePath + "/causation",
          parentData: data,
          parentDataProperty: "causation",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate22.errors : vErrors.concat(validate22.errors);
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
  validate36.errors = vErrors;
  return errors === 0;
}
validate36.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
