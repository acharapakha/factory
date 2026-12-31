import { describe, expect, it } from "bun:test";
import { falls } from "../restarts.ts";

const MINUTE = 60_000;

describe("restarts", () => {
  // Why: one bad evening must not use up the tries of a project that works, and a crash loop must still end.
  it("only ends within a short time count together", () => {
    let time = 0;
    const down = falls(
      () => time,
      () => {},
    );
    const next = (ranFor: number) => {
      time += ranFor;
      down.fell("one", "worker ended");
      const at = down.get("one")?.at;
      if (at !== undefined) {
        time = at;
        expect(down.isDue("one")).toBe(true);
        down.rose("one");
        return "again";
      }
      return "over";
    };
    expect([next(MINUTE), next(MINUTE), next(MINUTE), next(MINUTE)]).toStrictEqual(["again", "again", "again", "over"]);
    down.forget("one");
    for (let i = 0; i < 9; i++) expect(next(11 * MINUTE)).toBe("again");
  });

  // Why: a start that fails after a long good run must not look like another first end each time.
  it("failed starts count even if the programs ran well before", () => {
    let time = 0;
    const down = falls(
      () => time,
      () => {},
    );
    down.fell("one", "ended");
    down.rose("one");
    time += 60 * MINUTE;
    const pauses = Array.from({ length: 4 }, () => {
      down.fell("one", "not ready");
      return down.get("one")?.at !== undefined;
    });
    expect(pauses).toStrictEqual([true, true, true, false]);
  });

  // Why: the reason quotes a program's output, and the readiness of all projects has to fit into one small file.
  it("a reason becomes one short line", () => {
    const down = falls(
      () => 0,
      () => {},
    );
    down.fell("one", `a\n\u001b[31mb ${"x".repeat(5_000)}`);
    const { notice } = down.texts()?.one ?? expect.unreachable();
    expect(notice).toMatch(/: a \[31mb x+$/);
    expect(notice.length).toBeLessThan(400);
  });

  // Why: the output can hold a secret. What the factory does and which program ended must not go with it.
  it("what a program said stays apart from how it ended", () => {
    const down = falls(
      () => 0,
      () => {},
    );
    for (let i = 0; i < 4; i++) down.fell("one", "worker ended with exit code 1: Error: key abc");
    const { notice, output } = down.texts()?.one ?? expect.unreachable();
    expect(notice).toMatch(/stopped trying.*: worker ended with exit code 1$/);
    expect(output).toBe("Error: key abc");
  });
});
