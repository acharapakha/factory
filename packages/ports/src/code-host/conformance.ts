// Bun registration for the full code-host suite.
import { afterEach, describe, it } from "bun:test";
import { codeHostFullCases } from "../conformance/code-host.ts";
import type { ConformanceCodeHost } from "../conformance/code-host-stand-in.ts";

export { codeHostCases } from "../conformance/code-host.ts";
export type * from "../conformance/code-host-stand-in.ts";

/** Registers the code-host conformance suite under `label`. */
export function codeHostConformance(label: string, open: () => Promise<ConformanceCodeHost>): void {
  describe(`code-host conformance: ${label}`, () => {
    const opened: ConformanceCodeHost[] = [];
    async function fresh() {
      const fixture = await open();
      opened.push(fixture);
      return fixture;
    }
    afterEach(async () => {
      for (const fixture of opened.splice(0)) await fixture.dispose();
    });
    for (const { name, run } of codeHostFullCases()) it(name, () => run(fresh));
  });
}
