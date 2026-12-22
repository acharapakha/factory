import type { Verb } from "./index.ts";

export const startVerb: Verb = {
  name: "start",
  summary: "Start work on <ticket>.",
  async run({ args }) {
    if (args.length !== 1 || !args[0]?.trim()) return { status: "usage", message: "use factory start <ticket>" };
    // Once the ticket-reference contract is published, submit it through the SDK and the command receipt store.
    return { status: "refused", code: "intake_contract_unavailable" };
  },
};
