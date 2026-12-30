import type { WorkContext } from "@acharapakha/factory-contracts";
import type { Tool } from "@modelcontextprotocol/server";
import type { GatewayOptions } from "./tools.ts";

// Provider-facing argument hints. The registered contract validators enforce the full shapes and cross-field rules.
const text = { type: "string" };
const id = { type: "string", pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" };
const page = {
  limit: { type: "integer", minimum: 1, maximum: 50 },
  cursor: { type: "string", minLength: 1, maxLength: 512 },
};
const ref = {
  type: "object",
  additionalProperties: false,
  required: ["kind", "id"],
  properties: { kind: text, id, revision: id, digest: text },
};
const evidence = {
  type: "array",
  maxItems: 20,
  items: {
    type: "object",
    additionalProperties: false,
    required: ["variant"],
    properties: {
      variant: { enum: ["citation", "url", "file", "command", "test", "object"] },
      citationId: id,
      quote: text,
      url: text,
      retrievedAt: text,
      repo: text,
      commit: text,
      path: text,
      startLine: { type: "integer" },
      endLine: { type: "integer" },
      command: text,
      exitCode: { type: "integer" },
      excerpt: text,
      output: ref,
      name: text,
      outcome: { enum: ["passed", "failed"] },
      report: ref,
      ref,
    },
  },
};

/**
 * Fields of the briefing that are not filled yet, even where something is stored. The description names them, because
 * the published answer has no place for it and an agent must not take an empty field for an answer.
 */
const notProvided = [
  "adrRefs",
  "approvals",
  "humanSteps",
  "knowledgeRefs",
  "latestSummary",
  "openSteers",
  "openThreads",
  "pullRequestRefs",
  "sessionRefs",
  "spend",
  "summaryRefs",
  "transcriptAvailability",
] as const satisfies readonly (keyof WorkContext)[];

export const definitions = [
  {
    name: "checkpoint",
    description:
      "Before each larger step, say in plain words what you do now and what you expect next. Skip single commands. Rephrase refused text. After enough, continue without checkpoints.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["now"],
      properties: {
        now: { type: "string", minLength: 1, maxLength: 120 },
        next: { type: "array", maxItems: 6, items: { type: "string", minLength: 1, maxLength: 120 } },
      },
    },
  },
  {
    name: "pipeline_ask",
    description:
      "Before building, ask the owner about a fork, and nothing else. A genuine fork meets all three conditions. The choice arose during the work or review and neither the architecture nor the ticket settles it. The options have incompatible consequences for later work. The choice is hard to undo. Planned changes are expected, never critical. Decide everything else and say in the change what you decided. Recommend one option (o1 for the first, o2 for the second, etc.). It applies if time runs out. You can ask once, before your first commit: a commit made earlier in this run is dropped. After asking, end this turn immediately.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["to", "question", "options", "recommendedOptionId"],
      properties: {
        to: {
          type: "object",
          additionalProperties: false,
          required: ["variant"],
          properties: { variant: { enum: ["human"] } },
        },
        question: text,
        options: { type: "array", minItems: 2, maxItems: 6, uniqueItems: true, items: text },
        recommendedOptionId: { type: "string", pattern: "^o[1-6]$" },
      },
    },
  },
  {
    name: "delegate",
    description:
      "Stage parts of one change in order. Each helper uses a separate run and counts against this ticket's limits. Commit your changes and end the turn. Only a final result submits the plan for a decision.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["parts"],
      properties: {
        requestHandle: id,
        parts: {
          type: "array",
          minItems: 1,
          maxItems: 64,
          items: {
            type: "object",
            additionalProperties: false,
            required: ["objective", "paths"],
            properties: {
              objective: { type: "string", minLength: 1, maxLength: 4096 },
              paths: {
                type: "array",
                description: "Disjoint repository-relative files or directories. A trailing /** includes the subtree.",
                minItems: 1,
                maxItems: 64,
                items: { type: "string", minLength: 1, maxLength: 1024 },
              },
              dependsOn: {
                type: "array",
                description: "Zero-based indexes of earlier parts that must succeed first.",
                items: { type: "integer", minimum: 0, maximum: 62 },
              },
            },
          },
        },
      },
    },
  },
  {
    name: "evidence_read",
    description: "Read a reference or search evidence by text, item, kind or standing.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        ...page,
        ref,
        text,
        itemId: id,
        kinds: {
          type: "array",
          items: { enum: ["fact", "claim", "decision", "suggestion", "interpretation", "correction"] },
        },
        standing: {
          enum: [
            "unverified",
            "reported",
            "verified",
            "user_confirmed",
            "pending",
            "accepted",
            "rejected",
            "refuted",
            "superseded",
          ],
        },
      },
    },
  },
  {
    name: "get_work_context",
    description: `Read the briefing for a work item. Not provided yet: ${notProvided.join(", ")}. Empty or missing there means unknown, not none. linkedItems has only links into the item.`,
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["itemId", "depth"],
      properties: { itemId: id, depth: { enum: ["summary", "decisions", "full"] } },
    },
  },
  {
    name: "own_tool",
    description: "Run an approved own tool with the name and input schema listed in this run's rules.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["name", "input"],
      properties: { name: { type: "string", pattern: "^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$" }, input: { type: "object" } },
    },
  },
  {
    name: "pipeline_read",
    description: "Read a page of deliveries in this run's mailbox.",
    inputSchema: { type: "object", additionalProperties: false, properties: page },
  },
  {
    name: "record_evidence",
    description:
      "Record evidence. Include basis except for suggestions, rationale for decisions, reason for suggestions and corrections, citationId and quote for interpretations, and follows for corrections.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["variant", "statement", "evidence"],
      properties: {
        variant: { enum: ["claim", "decision", "suggestion", "interpretation", "correction"] },
        statement: text,
        evidence,
        basis: {
          type: "object",
          additionalProperties: false,
          required: ["variant"],
          properties: { variant: { enum: ["unverified", "reported"] }, verifyBy: text },
          description: "Unverified requires verifyBy. Reported requires supporting evidence.",
        },
        follows: {
          type: "object",
          additionalProperties: false,
          required: ["entryId", "relation"],
          properties: { entryId: id, relation: { enum: ["confirms", "refutes", "replaces"] } },
        },
        rationale: text,
        alternatives: { type: "array", items: text },
        reason: text,
        citationId: id,
        quote: text,
        clientCallId: id,
      },
    },
  },
] satisfies (Tool & { name: keyof GatewayOptions["handlers"] })[];
