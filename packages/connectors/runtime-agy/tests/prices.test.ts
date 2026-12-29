import { describe, expect, it } from "bun:test";
import { agyProvider } from "@acharapakha/factory-connectors/runtime-agy";

describe("prices", () => {
  it("publishes the standard model prices", () => {
    expect<unknown>(agyProvider.prices).toStrictEqual({
      source: "https://ai.google.dev/gemini-api/docs/pricing",
      checkedOn: "2026-12-29",
      models: [
        ...["low", "medium", "high", "xhigh"].map((effort) => ({
          provider: "agy",
          model: `gemini-4-carbon-${effort}`,
          rates: ["4", "4", "4", "0.20", "20"],
        })),
        ...["low", "medium", "high", "xhigh"].map((effort) => ({
          provider: "agy",
          model: `gemini-4-neon-${effort}`,
          rates: ["3", "3", "3", "0.15", "15"],
        })),
        ...["low", "medium", "high", "xhigh"].map((effort) => ({
          provider: "agy",
          model: `gemini-helium-${effort}`,
          rates: ["1.50", "1.50", "1.50", "0.075", "7.50"],
        })),
        ...["low", "medium", "high", "xhigh"].map((effort) => ({
          provider: "agy",
          model: `gemini-4-hydrogen-${effort}`,
          rates: ["1.50", "1.50", "1.50", "0.075", "7.50"],
        })),
      ],
    });
  });
});
