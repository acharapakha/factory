import { afterEach, expect, jest, onTestFinished, test } from "bun:test";

import { keepReady } from "@acharapakha/factory-platform-db";

afterEach(() => {
  jest.useRealTimers();
});

const login = { host: "", port: 1, database: "", password: { revealText: () => "" } };

// Why: a service that waits for ever without its database looks alive and does nothing. One that stops at the first
// dropped connection would not outlive a restart of the database.
test("a short loss is repaired, and a loss of a minute is reported once", async () => {
  jest.useFakeTimers();
  let back = true;
  let lost = 0;
  const ready = {
    open: true,
    async selfCheck() {
      ready.open = back;
      return back;
    },
  };
  const stop = keepReady(ready, login, () => lost++);
  onTestFinished(stop);
  ready.open = false;
  await jest.advanceTimersByTimeAsync(5_000);
  expect(ready.open).toBe(true);
  await Promise.resolve();

  back = false;
  ready.open = false;
  jest.advanceTimersByTime(60_000);
  expect(lost).toBe(0);
  jest.advanceTimersByTime(120_000);
  expect(lost).toBe(1);
});
