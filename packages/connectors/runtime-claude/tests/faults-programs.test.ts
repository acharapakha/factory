import "@acharapakha/factory-testkit-processes";
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { existsSync } from "node:fs";
import type { ClaudeValues } from "@acharapakha/factory-connectors/runtime-claude";
import { type RuntimeEvent, RuntimeFault, type SessionHandle } from "@acharapakha/factory-ports/worker-runtime";
import { alive, type Installed, input, install } from "./fake.ts";

let fake: Installed;

const refusal = (reason: string) => ({ name: RuntimeFault.name, reason });

async function last(handle: SessionHandle<ClaudeValues>): Promise<string | undefined> {
  let end: RuntimeEvent<ClaudeValues> | undefined;
  for await (const event of handle.turn(input)) end = event;
  return end?.type === "error" ? end.detail : end?.type;
}

describe("faults programs", () => {
  beforeEach(() => {
    fake = install();
  });

  afterEach(() => {
    fake.dispose();
  });

  it("a process outside the group can't keep the turn open", async () => {
    fake.set({ scenario: "escapes" });
    const handle = await fake.runtime.start(fake.spec);
    expect(await last(handle)).toBe("process_left_behind");
    expect(existsSync(fake.spec.runDir)).toBe(false);
    expect(fake.children().filter(alive)).toHaveLength(1);
    await expect(handle.close()).rejects.toMatchObject({ ...refusal("process_left_behind"), requiresHostCheck: true });
  });

  it("a stop doesn't hide a question that nothing ends", async () => {
    const handle = await fake.runtime.start(fake.spec);
    fake.set({ leaks: ["versionHangs", "versionIgnoresStop"] });
    const end = last(handle);
    await fake.versionEntered();
    expect(fake.children().filter(alive)).toHaveLength(1);
    await expect(handle.interrupt("stop")).rejects.toMatchObject(refusal("process_left_behind"));
    expect(await end).toBe("process_left_behind");
    expect(fake.launches()).toEqual([]);
  });
});
