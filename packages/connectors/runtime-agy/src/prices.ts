import type { ProviderConnector } from "@acharapakha/factory-ports/worker-runtime";

const ratesByModel = {
  "gemini-4-carbon": ["4", "4", "4", "0.20", "20"],
  "gemini-4-neon": ["3", "3", "3", "0.15", "15"],
  "gemini-helium": ["1.50", "1.50", "1.50", "0.075", "7.50"],
  "gemini-4-hydrogen": ["1.50", "1.50", "1.50", "0.075", "7.50"],
} as const;

export const agyPriceList: NonNullable<ProviderConnector["prices"]> = {
  source: "https://ai.google.dev/gemini-api/docs/pricing",
  checkedOn: "2026-12-29",
  models: Object.entries(ratesByModel).flatMap(([model, rates]) =>
    ["low", "medium", "high", "xhigh"].map((effort) => ({ provider: "agy", model: `${model}-${effort}`, rates })),
  ),
};
