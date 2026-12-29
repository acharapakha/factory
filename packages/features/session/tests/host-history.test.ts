import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { isDeepStrictEqual } from "node:util";
import { fixture, Lab, selected } from "./harness.ts";
import { closeHostFixtures, email, execution, fixtureHost, hash, raw, text } from "./host-fixture.ts";

describe("host history", () => {
  let lab: Lab;
  beforeEach(async () => {
    lab = new Lab();
    await lab.open();
  });
  afterEach(async () => {
    try {
      await closeHostFixtures();
    } finally {
      await lab.env?.teardown();
    }
  });
  // The worker and workflow really exchange these values over Temporal's payload codec.
  it("replayed workflow history carries the binding hash and no bearer, login, path or text", async () => {
    const f = fixture();
    const host = fixtureHost();
    host.options.hostId = "host";
    const provider = "claude";
    f.start.provider = provider;
    host.options.binding = async (request) => (isDeepStrictEqual(request, host.state.bound) ? "bound" : "unbound");
    const { calls } = await host.open();
    Object.assign(f.fakes, calls);
    f.fakes["scheduling.chooseProfile.v1"] = async () => ({ ...selected, provider, skipped: [] });
    const quota = f.fakes["usage.quotaState.v1"];
    if (!quota) expect.unreachable();
    f.fakes["usage.quotaState.v1"] = async (input) => ({ ...(await quota(input)), provider });
    f.fakes["session.recordAssembly.v1"] = async (input) => {
      Object.assign(host.receipt, input.fence, { sessionId: input.sessionId });
      return host.receipt;
    };
    f.fakes["session.bindRunToken.v1"] = async (request) => {
      host.state.bound = request;
      return request.fence;
    };
    const present = f.fakes["messaging.present.v1"];
    if (!present) expect.unreachable();
    f.fakes["messaging.present.v1"] = async (input) => ({
      ...(await present(input)),
      turnContentDigest: execution.turnContentDigest,
    });
    const { histories, result } = await lab.run(f);
    if (result.variant !== "completed") expect.unreachable();
    await lab.env.replay(`run/${f.start.runId}`);
    const token = host.state.token;
    if (!token) expect.unreachable();
    const bytes: string[] = [];
    for (const history of histories)
      JSON.stringify(history, (_key, value: unknown) => {
        if (value instanceof Uint8Array) bytes.push(Buffer.from(value).toString());
        if (typeof value === "string") bytes.push(value, Buffer.from(value, "base64").toString());
        return value;
      });
    const contents = bytes.join("\n");
    if (!contents.includes(hash(token))) expect.unreachable();
    for (const forbidden of [token, email, host.root, raw, text.objective])
      if (contents.includes(forbidden)) expect.unreachable();
  });
});
