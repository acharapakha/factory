import { describe, expect, it } from "bun:test";
import { codexProvider } from "@acharapakha/factory-connectors/runtime-codex";

describe("prices", () => {
  it("publishes the standard model prices", () => {
    expect(codexProvider.prices).toStrictEqual({
      source: "https://developers.openai.com/api/docs/pricing",
      checkedOn: "2026-12-29",
      models: [
        { provider: "codex", model: "gpt-6.3-astra", rates: ["8", "10", "10", "0.40", "40"] },
        { provider: "codex", model: "gpt-6.2-astra", rates: ["8", "10", "10", "0.40", "40"] },
        { provider: "codex", model: "gpt-6-astra", rates: ["10", "12.50", "12.50", "1", "50"] },
        { provider: "codex", model: "gpt-6.2-sol", rates: ["2", "2.50", "2.50", "0.10", "10"] },
        { provider: "codex", model: "gpt-6.1-sol", rates: ["2", "2.50", "2.50", "0.10", "10"] },
        { provider: "codex", model: "gpt-6-sol", rates: ["2", "2.50", "2.50", "0.20", "10"] },
        { provider: "codex", model: "gpt-6.1-terra", rates: ["1", "1.25", "1.25", "0.05", "5"] },
        { provider: "codex", model: "gpt-6-luna", rates: ["0.10", "0.125", "0.125", "0.01", "0.50"] },
      ],
    });
  });
});
