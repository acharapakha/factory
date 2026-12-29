// What the connectors' own tests can't show of the folder: they meet the rest through their ports.

import { expect, onTestFinished, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRunFolder, HostProblem, openTurn, removeFolder } from "@acharapakha/factory-platform/host-program";

// Why: whatever goes wrong with the rest, the run token must not stay on the disk.
test("the file with the token goes before the rest is tried", async () => {
  const folder = mkdtempSync(join(tmpdir(), "host-program-"));
  onTestFinished(() => rmSync(folder, { recursive: true, force: true }));
  const tokenFile = join(folder, "token");
  writeFileSync(tokenFile, "token");
  // No system takes this path, so its removal fails before it touches anything.
  await expect(removeFolder({ root: `${folder}\0`, tokenFile })).rejects.toThrow(
    expect.toSatisfy((error) => error instanceof HostProblem && error.reason === "run_folder_left_behind"),
  );
  expect(existsSync(tokenFile)).toBe(false);
});

// A close may be repeated after the owner has made the folder removable again.
test("a turn retries folder removal once for concurrent closes", async () => {
  const parent = mkdtempSync(join(tmpdir(), "host-program-"));
  const root = join(parent, "turn");
  onTestFinished(() => {
    chmodSync(parent, 0o700);
    rmSync(parent, { recursive: true, force: true });
  });
  const handle = openTurn({
    async prepare(_, keep) {
      const folder = await createRunFolder(root, {});
      keep(folder);
      chmodSync(parent, 0o500);
      throw new HostProblem("fatal", "prepare_failed");
    },
    format: () => "",
    async *read(reading) {
      reading.started();
      yield* reading.running.output;
      reading.finished();
      return { type: "turn.completed", stopReason: "end" } as const;
    },
  });
  const events = handle.turn({ sequence: 1, batch: "", objective: { text: "go" }, messages: [], possiblySeen: false });
  expect((await events.next()).value).toStrictEqual({
    type: "error",
    errorClass: "fatal",
    detail: "run_folder_left_behind",
  });
  await expect(handle.close()).rejects.toMatchObject({ reason: "run_folder_left_behind" });
  chmodSync(parent, 0o700);
  const retry = handle.close();
  const concurrent = handle.close();
  await Promise.all([retry, concurrent]);
  expect(retry).toBe(concurrent);
  expect(!existsSync(root)).toBeTruthy();
  mkdirSync(root);
  await handle.close();
  expect(existsSync(root)).toBeTruthy();
});

// A shared parent allows a different user to replace the run folder and read the token.
test("a writable parent and a preexisting run folder are refused", async () => {
  const root = mkdtempSync(join(tmpdir(), "turn-"));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  const turn = join(root, "turn");
  chmodSync(root, 0o777);
  await expect(createRunFolder(turn, {})).rejects.toMatchObject({ reason: "run_folder_unusable" });
  chmodSync(root, 0o700);
  mkdirSync(turn);
  await expect(createRunFolder(turn, {})).rejects.toMatchObject({ reason: "run_folder_unusable" });
});
