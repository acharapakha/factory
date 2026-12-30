import { describe, expect, it } from "bun:test";
import { checkConnector } from "../scripts/check-connector.ts";

describe("tracker title", () => {
  // Why: Connector check must catch unusable titles before it loads the conformance suite.
  it("refuses an invalid title with one sentence", async () => {
    for (const title of ["", " Tracker", "Tracker ", "A: B", "A\nB", "A\u2028B", "A\u007fB", "𐀀".repeat(35)]) {
      const errors: string[] = [];
      const status = await checkConnector(["work-source", "/tracker", "--locked"], {
        writeError: (message) => errors.push(message),
        run: () => expect.unreachable(),
        load: async (file) => {
          expect(file).toBe("/tracker/index.ts");
          return { connector: { id: "tracker", title, open() {} } };
        },
      });
      expect(status).toBe(1);
      expect(errors).toEqual([
        'A tracker title must have 1–34 characters with no surrounding whitespace, control characters, line breaks or ": ".',
      ]);
    }
  });
});
