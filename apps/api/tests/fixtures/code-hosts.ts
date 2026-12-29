import type { CodeHostEntry } from "../../src/bindings/code-hosts.ts";

interface Repo {
  readonly owner: string;
  readonly name: string;
}

interface Place {
  readonly account: string;
  readonly repo: Repo;
}

/** What the setup asked of the second code host, in order. */
export const calls: unknown[][] = [];

/** A code host beside GitHub, with a place and links of its own. */
export const second: CodeHostEntry = {
  id: "connector-second",
  place({ codeHostInstanceId, externalRepoId }: Parameters<CodeHostEntry["place"]>[0]): Place | undefined {
    const [, account] = /^second:([^:]+)$/.exec(codeHostInstanceId ?? "") ?? [];
    const [, owner, name] = /^([^:]+):([^:]+)$/.exec(externalRepoId ?? "") ?? [];
    return account && owner && name ? { account, repo: { owner, name } } : undefined;
  },
  repositoryName: ({ repo }: Place) => `second.example/${repo.owner}/${repo.name}`.toLowerCase(),
  pullRequestUrl: (connectorInstanceId: string, { owner, name }: Repo, n: number) =>
    connectorInstanceId.startsWith("second:") ? `https://second.example/${owner}/${name}/pulls/${n}` : undefined,
  open: ({ account, repo }: Place) => ({
    async mirrorRepository({ branch, path }: { branch: string; path: string }) {
      calls.push(["copy", account, `${repo.owner}/${repo.name}`, branch, path.endsWith("/main")]);
      return { ok: true, value: { revision: "a".repeat(40) } };
    },
    async mergeRule(target: Repo, branch: string) {
      calls.push(["rule", account, `${target.owner}/${target.name}`, branch]);
      return {
        ok: true,
        value: {
          requiresChecks: true,
          requiresUpToDate: true,
          requiresMergeQueue: false,
          requiredApprovals: 0,
          requiresCodeOwnerReview: false,
          requiresConversationResolution: false,
        },
      };
    },
    async dispose() {
      calls.push(["dispose", account]);
    },
  }),
};

/** A code host that gives no links. */
export const quiet = { ...second, id: "connector-quiet", pullRequestUrl: () => undefined };
