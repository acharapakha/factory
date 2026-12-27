import assert from "node:assert/strict";
import { test } from "node:test";
import { forReplay } from "@acharapakha/factory-testkit/replay";

const inline = (map: object) =>
  `\n//# sourceMappingURL=data:application/json;charset=utf-8;base64,${Buffer.from(JSON.stringify(map)).toString("base64")}`;

// Why: a replay never frees the map that it parsed. A suite of some 70 replays would end with an error in WebAssembly.
test("a bundle for replays keeps its code and has nothing to parse in its source map", () => {
  // Bundled code can hold such a comment as text, and only the last one is the bundle's own.
  const source = `run();${inline({ mappings: "text" })}\nmore();`;
  const { code } = forReplay({ code: source + inline({ version: 3, sources: ["a.ts"], names: [], mappings: "AAAA" }) });
  assert.ok(code.startsWith(`${source}\n//# sourceMappingURL=`));
  const map = JSON.parse(Buffer.from(code.slice(code.lastIndexOf("base64,") + 7), "base64").toString());
  assert.equal(map.mappings, "");
  assert.throws(() => forReplay({ code: "run();" }), /no inline source map/);
});
