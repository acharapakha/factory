import { expect } from "bun:test";

/**
 * The bundle with an empty source map, for a replay. A replay runs in the test's own thread, where each one that meets
 * an error keeps the parsed map for good. With the whole map, some 70 of them fill the 4 GiB that the parser can have.
 */
export function forReplay({ code }: { readonly code: string }): { code: string } {
  const map = { version: 3, file: "replay.js", sources: [], names: [], mappings: "" };
  const at = code.lastIndexOf("\n//# sourceMappingURL=");
  expect(at > 0, "the bundle has no inline source map").toBeTruthy();
  const inline = Buffer.from(JSON.stringify(map)).toString("base64");
  return { code: `${code.slice(0, at)}\n//# sourceMappingURL=data:application/json;charset=utf-8;base64,${inline}` };
}
