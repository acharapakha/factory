import type { CheckLogs } from "./check-evidence.ts";
import { readGuide } from "./guide.ts";
import type { githubCodeHost } from "./index.ts";

type Place = Parameters<typeof readGuide>[1];

/** What an app's list of code hosts takes of GitHub, through the installed `gh`. */
export const codeHostEntry = (host: typeof githubCodeHost) => ({
  id: "connector-github",
  /** Reads `github:gh:<hostname>:<account>` and `<owner>:<name>`. Project setup has the same rule in `githubRepository`. */
  place({ codeHostInstanceId, externalRepoId }: { codeHostInstanceId: string; externalRepoId: string }) {
    const [, hostname, account] = /^github:gh:([^:]+):([^:]+)$/.exec(codeHostInstanceId) ?? [];
    const [, owner, name] = /^([^:]+):([^:]+)$/.exec(externalRepoId) ?? [];
    return hostname && account && owner && name ? { hostname, account, repo: { owner, name } } : undefined;
  },
  /** Check logs can be read on github.com only. */
  open: ({ hostname, account, repo }: Place, checkLogs: CheckLogs) =>
    host({ gh: { hostname, account, allowedRepos: [repo] }, ...(hostname === "github.com" && { checkLogs }) }),
  readGuide: (place: Place) => readGuide(host, place),
});
