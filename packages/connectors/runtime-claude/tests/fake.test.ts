import assert from "node:assert/strict";
import { appendFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { install } from "./fake.ts";

// Why: a test looks at these files while the fake program writes them. A line can be there in part, and a new file is
// empty at first. Neither is a start, a broken record or a process.
test("only a whole line of the fake's records counts", (t) => {
  const fake = install();
  t.after(() => fake.dispose());
  const write = (record: string, text: string) => appendFileSync(join(fake.root, `control.json.${record}`), text);
  write("launches", "");
  write("children", "");
  assert.deepEqual([fake.allLaunches(), fake.children()], [[], []]);
  const [first, second] = [1, 2].map((pid) => `${JSON.stringify({ pid, args: ["--print", "--model"] })}\n`);
  assert.ok(first && second);
  const half = second.indexOf(',"--model"');
  write("launches", first + second.slice(0, half));
  write("children", "41\n4");
  assert.deepEqual([fake.allLaunches().map(({ pid }) => pid), fake.children()], [[1], [41]]);
  write("launches", second.slice(half));
  write("children", "2\n");
  assert.deepEqual(
    [fake.allLaunches().map(({ pid }) => pid), fake.children()],
    [
      [1, 2],
      [41, 42],
    ],
  );
});
