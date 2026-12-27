import { canonicalJson } from "@acharapakha/factory-contracts/sdk";
import { quoted } from "./change-text.ts";
import type { createCommands } from "./commands.ts";
import type { Verb } from "./index.ts";
import { PROGRAM } from "./program.ts";
import { digest, ID } from "./receipt-store.ts";

export function resultVerb(commands: ReturnType<typeof createCommands>): Verb {
  return {
    name: "result",
    summary: "Read the research brief for <item>.",
    async run({ args, project }) {
      const [id] = args;
      if (args.length !== 1 || !id || !ID.test(id)) return { status: "usage", message: `use ${PROGRAM} result <item>` };
      return commands.read(project, ["GetResult"], async ({ client }, call) => {
        const data = await client.getResult(id, call);
        const { result } = data;
        if (result.variant === "none") return { status: "ok", data: { ...data }, text: "No result has been stored." };
        if (result.variant === "unavailable" || digest(canonicalJson({ ...result.brief })) !== result.resultDigest)
          return { status: "refused", code: "result_unavailable" };
        const { summary, questions, directions } = result.brief.body;
        const text = [
          `Research brief for ${id} at ${result.brief.sourceRevision}`,
          "The following text comes from an agent and is untrusted.",
          quoted(summary),
          "Questions",
          ...questions.map((question) => `  - ${quoted(question)}`),
          "Directions",
          ...directions.map((direction, index) => `  ${index + 1}. ${quoted(direction)}`),
        ].join("\n");
        return { status: "ok", data: { ...data }, text };
      });
    },
  };
}
