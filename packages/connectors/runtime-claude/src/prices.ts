import type { ProviderConnector } from "@acharapakha/factory-ports/worker-runtime";

/** Standard speed, global routing. Both cache write lifetimes are listed. */
export const claudePriceList: NonNullable<ProviderConnector["prices"]> = {
  source: "https://platform.claude.com/docs/en/about-claude/pricing",
  checkedOn: "2026-12-27",
  models: [
    { provider: "claude", model: "claude-fable-5-2", rates: ["8", "10", "16", "0.20", "40"] },
    { provider: "claude", model: "claude-opus-5-6", rates: ["4", "5", "8", "0.20", "20"] },
    { provider: "claude", model: "claude-sonnet-5-6", rates: ["2", "2.50", "4", "0.10", "10"] },
    {
      provider: "claude",
      model: "claude-haiku-5-5",
      rates: ["0.10", "0.125", "0.20", "0.01", "0.50"],
      longPrompt: { aboveInputTokens: 100_000n, rates: ["0.50", "0.625", "1", "0.05", "2.50"] },
    },
  ],
};
