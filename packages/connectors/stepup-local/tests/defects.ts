// Intentionally defective bindings. Only run through the conformance test.
import { createHash } from "node:crypto";
import { type LocalStepUpOptions, localStepUp, memoryStepUpStore } from "@acharapakha/factory-connectors/stepup-local";
import type { StepUp } from "@acharapakha/factory-ports/step-up";
import { stepUpCases } from "@acharapakha/factory-ports/step-up/conformance";

const otherCode = "fixture-recovery-one";
const code = "081804";
const seed = Buffer.from("12345678901234567890");

export const bindings: { label: string; cases: ReturnType<typeof stepUpCases> }[] = [];

function defect(label: string, wrap: (port: StepUp, config: LocalStepUpOptions) => Partial<StepUp>) {
  const cases = stepUpCases(
    async (now) => {
      const config = {
        seed,
        recoveryHashes: [createHash("sha256").update(otherCode).digest("hex")],
        store: memoryStepUpStore(),
        now,
        monotonicNow: now,
      };
      const port = localStepUp(config);
      return { ...port, ...wrap(port, config) };
    },
    { validCode: code, otherCode, seed },
  );
  bindings.push({ label, cases });
}

defect("control", () => ({}));

// Credential spends still serialize. Wrong answers lock only their own ID, losing concurrent owner updates.
defect("per challenge", (port, config) => {
  const split = localStepUp({
    ...config,
    store: {
      async transact(operation) {
        const snapshot = await config.store.transact((state) => structuredClone(state));
        const result = operation(snapshot);
        await config.store.transact((state) => Object.assign(state, snapshot));
        return result;
      },
    },
  });
  const queues = new Map<string, Promise<unknown>>();
  return {
    verify(id, answer, digest) {
      if (answer) return port.verify(id, answer, digest);
      const previous = queues.get(id) ?? Promise.resolve();
      const next = previous.then(() => split.verify(id, answer, digest));
      queues.set(id, next);
      return next;
    },
  };
});

defect("late issue", (port) => {
  let verifying = false;
  return {
    async verify(...args) {
      if (args[0] === "escaped") return { ok: false, error: { kind: "invalid_code", attemptsLeft: 4 } };
      verifying = true;
      const result = await port.verify(...args);
      verifying = false;
      return result;
    },
    async challenge(...args) {
      if (verifying) return { ok: true, value: "escaped" };
      return port.challenge(...args);
    },
  };
});
defect("double proof", (port) => {
  const active = new Map<string, string>();
  return {
    async verify(id, answer, digest) {
      const first = active.get(id);
      if (first && first !== answer)
        return {
          ok: true,
          value: { challengeId: id, approvalId: "ap-1", aggregateDigest: digest, method: "recovery" },
        };
      active.set(id, answer);
      const result = await port.verify(id, answer, digest);
      active.delete(id);
      return result;
    },
  };
});
defect("spent loser", (port) => ({
  async verify(...args) {
    const result = await port.verify(...args);
    if (!result.ok && result.error.kind === "challenge_closed" && args[1] === otherCode) {
      const extra = await port.challenge("extra", args[2]);
      if (extra.ok) await port.verify(extra.value, otherCode, args[2]);
    }
    return result;
  },
}));
defect("lock probe", (port) => ({
  async health() {
    await port.challenge("probe", "probe");
    return { status: "ok" };
  },
}));
defect("health", (port) => ({
  async health() {
    const probe = await port.challenge("probe", "probe");
    if (probe.ok) await port.verify(probe.value, "", "probe");
    return { status: "ok" };
  },
}));
for (const channel of ["result", "bytes", "error", "readiness", "stdout", "stderr"] as const) {
  defect(channel, (port) => {
    let seen = false;
    return {
      async verify(...args) {
        seen = true;
        const result = await port.verify(...args);
        if (result.ok && channel === "bytes")
          return { ...result, value: { ...result.value, seed: new Uint8Array(seed) } };
        if (result.ok && channel === "result") return { ...result, value: { ...result.value, answer: code } };
        if (!result.ok && channel === "error" && args[1] === code && result.error.kind === "challenge_closed")
          return { ...result, error: { ...result.error, seed } };
        if (channel === "stdout") process.stdout.write(code);
        if (channel === "stderr") process.stderr.write(seed);
        return result;
      },
      async health() {
        if (seen && channel === "readiness") return { status: "ok", detail: seed.toString("base64") };
        return port.health();
      },
    };
  });
}
