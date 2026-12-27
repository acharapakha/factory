import { randomUUID } from "node:crypto";
import { canonicalJson } from "@acharapakha/factory-contracts/sdk";
import { quoted } from "./change-text.ts";
import type { createCommands } from "./commands.ts";
import type { Verb } from "./index.ts";
import { commandLine, PROGRAM } from "./program.ts";
import { digest, ID } from "./receipt-store.ts";

export function resultVerb(commands: ReturnType<typeof createCommands>): Verb {
  return {
    name: "result",
    summary: "Read the research brief or report for <item>.",
    async run({ args, project }) {
      const [id] = args;
      if (args.length !== 1 || !id || !ID.test(id)) return { status: "usage", message: `use ${PROGRAM} result <item>` };
      return commands.read(project, ["GetResult"], async ({ client, operations }, call) => {
        const data = operations.includes("GetResearchResult")
          ? await client.getResearchResult(id, call)
          : await client.getResult(id, call);
        const { result } = data;
        if (result.variant === "none") return { status: "ok", data: { ...data }, text: "No result has been stored." };
        if (
          result.variant === "unavailable" ||
          digest(canonicalJson({ ...(result.variant === "brief" ? result.brief : result.report) })) !==
            result.resultDigest
        )
          return { status: "refused", code: "result_unavailable" };
        if (result.variant === "report") {
          const { findings, references, unverified, recommendations, followUps } = result.report.body;
          const text = [
            `# Research report for ${id} at ${result.report.sourceRevision}`,
            "The following text comes from an agent and is untrusted.",
            "## Findings",
            quoted(findings),
            "## Repository references",
            ...references.map(({ path, line }) => `- ${quoted(path)} line ${line}`),
            "## UNVERIFIED",
            quoted(unverified),
            "## Recommendations",
            quoted(recommendations),
            "## Follow-ups",
            quoted(followUps),
          ].join("\n");
          return { status: "ok", data: { ...data }, text };
        }
        const { summary, questions, directions } = result.brief.body;
        const text = [
          `Research brief for ${id} at ${result.brief.sourceRevision}`,
          "The following text comes from an agent and is untrusted.",
          quoted(summary),
          "Questions",
          ...questions.map((question) => `  - ${quoted(question)}`),
          "Directions",
          ...directions.map((direction, index) => `  ${index + 1}. ${quoted(direction)}`),
          ...("expectedRevision" in result && result.expectedRevision
            ? [commandLine(project, "direction", id, "<number|decline>")]
            : []),
        ].join("\n");
        return { status: "ok", data: { ...data }, text };
      });
    },
  };
}

export function directionVerb(commands: ReturnType<typeof createCommands>): Verb {
  return {
    name: "direction",
    summary: "Choose a numbered direction or decline the research brief.",
    async run({ args, project }) {
      const [id, selected] = args;
      const choice = (["1", "2", "3", "4", "5", "6", "decline"] as const).find((c) => c === selected);
      if (args.length !== 2 || !id || !ID.test(id) || !choice)
        return { status: "usage", message: `use ${PROGRAM} direction <item> <number|decline>` };
      return commands.read(project, ["GetResearchResult", "SubmitDirection", "GetCommand"], async (scope, call) => {
        const { result } = await scope.client.getResearchResult(id, call);
        if (
          result.variant !== "brief" ||
          !result.expectedRevision ||
          result.brief.itemId !== id ||
          digest(canonicalJson({ ...result.brief })) !== result.resultDigest
        )
          return { status: "refused", code: "result_unavailable" };
        const {
          expectedRevision,
          resultDigest,
          brief: { traversalId },
        } = result;
        return commands.submit({
          commandId: randomUUID(),
          project: scope.project,
          operation: "SubmitDirection",
          input: { id, expectedRevision, traversalId, resultDigest, choice },
          send: (client, commandId, { id, expectedRevision, ...payload }, request) =>
            client.submitDirection(
              id,
              { commandId, schemaId: "urn:factory:work:SubmitDirection:1", expectedRevision, payload },
              request,
            ),
        });
      });
    },
  };
}
