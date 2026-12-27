import assert from "node:assert/strict";
import { test } from "node:test";
import { changeText, failureText } from "../src/words/index.ts";

// Why: the reason comes from a tracker as open text, and names like these exist on every plain object.
test("an unknown reason is shown as it is, also one that every object knows", () => {
  for (const reason of ["constructor", "toString", "brand_new"])
    assert.equal(failureText(reason), `Reason: ${reason}.`);
});

// Why: a browser has no Buffer, and its latin1 decoder would turn 0x80 to 0x9f into other signs.
test("bytes that are no UTF-8 are written out without Node", () => {
  const { Buffer } = globalThis;
  let lines: readonly string[];
  try {
    Reflect.deleteProperty(globalThis, "Buffer");
    ({ lines } = changeText(Uint8Array.of(0x2b, 0x41, 0x5c, 0x80, 0x9f, 0xff)));
  } finally {
    globalThis.Buffer = Buffer;
  }
  assert.deepEqual(lines, ["!+A\\\\\\x{80}\\x{9f}\\x{ff}"]);
});
