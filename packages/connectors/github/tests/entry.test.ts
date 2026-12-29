import { describe, expect, it } from "bun:test";
import { githubEntry } from "@acharapakha/factory-connectors/github";

describe("entry", () => {
  // Why: without the logs a failed check gives the writer nothing to work with, and no other host has such logs.
  it("the entry reads check logs on github.com only", async () => {
    const sha = "a".repeat(40);
    const checkLogs = { protectedValues: () => [], clean: async () => true };
    const answer = async (hostname: string) => {
      const place = githubEntry.place({
        codeHostInstanceId: `github:gh:${hostname}:octo`,
        externalRepoId: "example:shop",
      });
      if (!place) expect.unreachable();
      const host = githubEntry.open(place, checkLogs);
      // A repository outside the allowlist ends the read before any login or request.
      const repo = { owner: "example", name: "other" };
      const checks = { headSha: sha, overall: "failed", entries: [], observedAtMs: 0 } as const;
      const read = await host.readCheckEvidence({ repo, headSha: sha, baseSha: "b".repeat(40), checks });
      await host.dispose();
      return read;
    };
    expect(await answer("github.com")).toStrictEqual({ kind: "unavailable", reason: "identity_unknown" });
    expect(await answer("github.example")).toStrictEqual({ kind: "unavailable", reason: "log_withheld" });
  });
});
