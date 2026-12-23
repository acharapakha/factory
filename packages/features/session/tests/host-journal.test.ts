import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { test } from "node:test";
import { execution, fixtureHost } from "./host-fixture.ts";

// Stop the final write at every boundary. A reader must see precisely the pre-rename or post-rename seal.
for (const cut of ["open", "writeFile", "chmod", "sync", "close", "rename", "directory"] as const) {
  test(`journal interruption at ${cut}`, async (t) => {
    const f = fixtureHost(t);
    const a = await f.open();
    await a.ready();
    const { open, rename } = fs;
    let writing = false;
    let sawCut = false;
    const crash = () => {
      sawCut = true;
      throw new Error(f.root);
    };
    f.state.turn = async function* () {
      writing = true;
      yield { type: "session.started", nativeSessionId: "native", cliVersion: f.pins.cliVersion };
      yield { type: "turn.completed", stopReason: "end" };
    };
    t.mock.method(fs, "open", async (...args: Parameters<typeof open>) => {
      const [path] = args;
      if (!writing) return open(...args);
      if (path === f.root && cut === "directory") crash();
      if (typeof path !== "string" || !path.includes("/journal-")) return open(...args);
      if (cut === "open") crash();
      const file = await open(...args);
      if (cut === "close") {
        const close = file.close.bind(file);
        t.mock.method(file, "close", async () => {
          await close();
          crash();
        });
      } else if (cut === "sync" || cut === "writeFile" || cut === "chmod") t.mock.method(file, cut, crash);
      return file;
    });
    t.mock.method(fs, "rename", async (...args: Parameters<typeof rename>) => {
      if (writing && cut === "rename" && String(args[1]).includes("/journal-")) crash();
      return rename(...args);
    });
    await assert.rejects(a.run(execution), { type: "turn_lost" });
    assert.ok(sawCut);
    const visible = await a.read();
    assert.ok(visible.variant === "found");
    assert.equal(visible.phase, cut === "directory" ? "completed" : "started");
    assert.equal(visible.result?.variant, cut === "directory" ? "completed" : undefined);
  });
}
