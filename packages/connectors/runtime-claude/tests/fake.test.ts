import { expect, onTestFinished, test } from "bun:test";
import { appendFileSync } from "node:fs";
import { join } from "node:path";
import { install } from "./fake.ts";

// Why: a test looks at these files while the fake program writes them. A line can be there in part, and a new file is
// empty at first. Neither is a start, a broken record or a process.
test("only a whole line of the fake's records counts", () => {
  const fake = install();
  onTestFinished(() => fake.dispose());
  const write = (record: string, text: string) => appendFileSync(join(fake.root, `control.json.${record}`), text);
  write("launches", "");
  write("children", "");
  expect([fake.launches(), fake.children()]).toStrictEqual([[], []]);
  const [first, second] = [1, 2].map((pid) => `${JSON.stringify({ pid, args: ["--print", "--model"] })}\n`);
  if (!(first && second)) expect.unreachable();
  const half = second.indexOf(',"--model"');
  write("launches", first + second.slice(0, half));
  write("children", "41\n4");
  expect([fake.launches().map(({ pid }) => pid), fake.children()]).toStrictEqual([[1], [41]]);
  write("launches", second.slice(half));
  write("children", "2\n");
  expect([fake.launches().map(({ pid }) => pid), fake.children()]).toStrictEqual([
    [1, 2],
    [41, 42],
  ]);
});
