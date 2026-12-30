import type { OpenCodeHost } from "@acharapakha/factory-ports/code-host/conformance";
import { baseSha, connectorFor, memoryRemote, nextSha, repo, secondSha, thirdSha } from "./index.ts";

export const open: OpenCodeHost = async (token) => {
  const remote = memoryRemote();
  return {
    host: connectorFor(remote).open({
      secret: async (name) => {
        if (name !== "token") throw new Error("Unknown example login name");
        return token;
      },
    }),
    gaps: { mergeQueue: true, hostChecks: true, branchProtection: true, repoVisibility: true },
    repo,
    mirrorPath: "/memory/mirror.git",
    baseSha,
    nextSha,
    secondSha,
    thirdSha,
    canarySecrets: [token],
    async observePr(prNumber) {
      const pr = remote.pulls.get(prNumber);
      if (!pr) throw new Error("Missing example pull request");
      return { state: pr.state, merged: pr.merged, comments: [...pr.comments] };
    },
    async setChecksOnSha() {
      // This example host has no native checks.
    },
    async mutateRemotePr(prNumber, patch) {
      const pr = remote.pulls.get(prNumber);
      if (!pr) throw new Error("Missing example pull request");
      Object.assign(pr, patch);
    },
    async setRemoteRef(branch, revision) {
      if (revision === null) remote.refs.delete(branch);
      else remote.refs.set(branch, revision);
    },
    async injectNextProbeFailure(kind) {
      remote.faultProbe(kind);
    },
    async injectNextWriteTimeout(target) {
      remote.loseReply(target);
    },
    getPushMutationCount: async () => remote.countPushes(),
    getMergeMutationCount: async () => remote.countMerges(),
    dispose: async () => {},
  };
};
