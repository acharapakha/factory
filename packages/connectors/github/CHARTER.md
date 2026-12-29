---
kind: connector
name: github
purpose: Authenticates with a GitHub App or CLI login, checks repository access and verifies webhooks.
owner: core
implements_port: code-host
imports: [contracts, platform-scan, ports/code-host]
external:
  - { name: yaml, verdict: direct, reason: "YAML 1.2 parser for the guard workflow audit" }
  - {
      name: marked,
      dev: true,
      verdict: direct,
      reason: "GFM parser for verifying untrusted-and-sensitive plain-text render output in tests",
    }
---

# connector-github (module)

Provides GitHub App and GitHub CLI authentication, branch pushes, pull requests, merges, remote checks and inbound webhook verification for the code-host port.

## Boundary

- **Owns** GitHub API requests, credential scope and lifetime, Git transport and verification and normalization of GitHub deliveries.
- The application chooses an App installation or an existing `gh` login. Only the login binding may ask GitHub CLI for the configured account's token. The connector never logs secrets or decides what a delivery should trigger.
- With `gh`, the owner's account makes commits, opens and updates PRs, and merges. GitHub sees that account as the actor. A push preserves the author and committer fields of existing Git objects. An account ID alone cannot distinguish automation from a human edit.
- The login binding snapshots an explicit repository allowlist at construction.
  It refuses other repositories before any request and rejects signed events for unlisted repositories.
  It checks the account at `/user`.
  Delivery uses that identity or an installation grant scoped to the repository.
  GitHub enforces access on each request.
  Explicit access checks still verify the repository role or installation permissions.
- May import contracts, platform-scan, its own port and Node built-ins. Pushes and probes use the host's Git executable in a fresh bare repository. Both bindings pass the token through an isolated Git environment with helpers and user configuration disabled.

## Interface

- `findGitHubRepository(address)` uses the active GitHub CLI login to check one named repository before a project allowlist exists, without requesting a token or following repository renames. It returns GitHub's canonical name and default branch for a writable nonempty repository, or a typed refusal.
- `findGitHubRepositories(origin?)` gives the choices for a first setup with the same login check, and one time limit for all its reads. A github.com `origin` that the account can push to is the only choice, even if it is empty. Otherwise it lists the repositories among the first 500 that the account can push to, the last pushed first, with owner, name and visibility, without archived and disabled ones. `complete` is false if there are more, or if the list moved between pages; then one entry doesn't mean there is only one. Without a login or with an unreadable answer it returns `github_login`.
- `githubEntry` is what an app's list of code hosts takes: the `id` `connector-github`, `place` for a repository's IDs (or nothing), `invalidIds`, `repositoryName(place)` in lower case for comparing projects, `pullRequestUrl`, `open(place, checkLogs?)`, which reads check logs on github.com only, and `readGuide(place)`.
- `githubReadGuide(place)` describes the browser login and checks the named account and repository on github.com with a fresh CLI binding. Its `diagnoseAccess` option preserves a missing repository and treats malformed replies as unknown.

- `githubCodeHost(options)` exposes `capabilities()`, `health(repo?)`, `pushBranch(input)`, `probeRef(input)`, `verifyWebhook(input)`, `checkAccess(repo, permissionSet)` and `dispose()`. The application supplies App and installation IDs and a private key callback, or a `gh` hostname, account and allowed repositories. Either can supply a webhook secret callback. See the [package guide](README.md).
- Health checks the live installation or login. The login uses the existing `service_account` capability and omits App identifiers. With a repository it also checks read access. The connector's `checkAccess(repo, permissionSet)` returns the installation grants or the verified repository roles for that login, or a typed refusal.
- `pushBranch` atomically updates a SHA-1 or SHA-256 branch with a lease. With a non-null `expectedOldSha`, `headSha` must be a strict descendant in the mirror. An unchanged, amended or rewritten commit is refused with reason `non_fast_forward` once the ancestry is known. Missing or unreadable history is `host_unreadable`. These local refusals are marked `notSent` and precede the request for write access. It rejects linked or alternate object stores before requesting write access. For both `pushBranch` and `headIncludesBase`, the host owns the mirror, fills it by fetch and keeps it stable during a call.
- `probeRef` compares the remote branch with an expected commit using read access. Callers can reconcile an uncertain push without retrying it.
- `mirrorRepository({ repo, branch, path })` makes or updates a bare copy of one branch and returns the commit that this call fetched. The port's suite covers a first copy, an update and a missing branch. The credential goes to Git through its environment alone. The copy names its repository. A folder that names another one, two addresses, or any setting Git doesn't write for a new copy is refused. Two calls at the same time each return the commit they fetched themselves. A failed fetch is an error, so an old commit is never returned as the current one. The first copy appears under its name only when it is complete. Each Git step has `mirrorTimeoutMs`, 10 minutes by default.
- `publishedTexts({ mirrorPath, baseSha, headSha }, executeGit?)` reads what a push of these commits would make public: every commit's message as it is stored and as its declared encoding gives it, the names of the files that any of them added, changed or removed, and every added line.
  What is removed can have any size.
  It also finds what a later commit removed, needs no login and asks nobody.
  `joins` names the commits that joins made.
  One with two parents is compared with the second, the target branch, so the target's own work is left out.
  A line can then appear twice.
  The texts are untrusted.
  An answer is complete or an error.
- `changedFiles({ mirrorPath, baseSha, headSha }, wanted, executeGit?)` lists the files that differ between the two commits, with both texts of those that `wanted` names.
  A renamed file is one removed and one added.
  A side without a text is a link, no UTF-8 or larger than 4 MB.
  Git only reads objects, so nothing of the change can run.
- `pullRequestUrl(connectorInstanceId, repo, number)` gives the address of a pull request on the host that this instance ID names. It asks nobody. Another connector's ID gives nothing.
- `openPr` and `updatePr` write only rendered text whose digest matches the approval.
  An open sends the request once with a hidden hash of the operation ID.
  The probe reads the returned number or searches the history for that marker when the answer was lost.
  An update first compares the previous digest, branches and head on that pull request.
- `closePr` checks the pull request and its live head before sending the close, which GitHub cannot condition on that head, then keeps the branch and attempts the comment once after confirmation.
- `prStatus(repo, number)` says for one head commit whether an open pull request can be merged, what its reviews say, whose requested review is outstanding, and whether it is open, closed or merged, with the merge commit. Only this connector has it. Each person's last review counts, without comments, also if GitHub's rules don't count that person. A dismissed one decides nothing. It doesn't say whether a rule requires a review. `calculating` means GitHub hasn't worked out yet whether it can be merged. An incomplete or contradictory answer is an error, as is a draft state that disagrees with the draft flag. It reads the pull request and the reviews twice each and refuses if the head, state, draft flag, merge commit, mergeability, requested reviews or review decision differ. Only a result after `calculating` may differ.
- `mergeRule(repo, branch)` says what GitHub itself requires before a merge, by its rulesets or a classic protection: checks, an up-to-date branch, a merge queue, a number of approvals, code owners, and resolved conversations. Only this connector has it. The strictest rule counts. `requiresUpToDate` is null if it can't be read; each of the last four is then unknown with a reason, never "not required". It doesn't look at who may bypass the rule. If a ruleset asks named teams for a review and no count is set, the number of approvals is unknown.
- `getChecks` reads the suites of one commit before and after its runs and combined statuses.
  The port's `judgeChecks` requires the checks named by the project to succeed.
  A queued suite of another app without a run is waited for until five minutes after it was made, since some apps never start theirs.
  Without that time in GitHub's answer it is waited for.
  The waiting poll reads only the commit.
  Before a merge or queue entry and when verifying the merged commit, the connector also reads the target branch's rulesets and classic protection.
  A missing check or one from the wrong app leaves the result pending with the check's name.
  Unreadable rules on a protected branch prevent the write and leave verification unavailable.
- `readQueue` reads the pull request, including its text, head, base, current target tip, queue availability and entry, in one query.
  It reports a conflict only when GitHub returns `CONFLICTING` on an open pull request.
  The broker checks this observation against the approval and uses `mirrorIncludes` for ancestry of the two pinned commits before a direct merge.
  An incomplete answer fails the read.
  `queue_merge_unconfirmed` means the queue reports a merge that the pull request does not yet show.
- `mergePr` sends the expected head as `sha` and `enqueuePr` sends it as `expectedHeadOid` with the observed pull request ID.
  GitHub compares the head atomically.
  Text, the base and checks can change between the broker's observation and the write.
  A queue entry alone proves no merge.
  After a lost answer the broker uses `readQueue` for a queue entry and `probeMerge` for the merged commit and its parents.
  GitHub removes the current entry during `dequeuePr`, including a replacement made during that call.
  A GitHub App needs a permission for merge queues, which the connector doesn't ask for.
- `readCheckEvidence` requires `checkLogs`, supported on github.com. A cancelled run is replaced by a newer run of the same workflow, event and branch on that commit that completed with success or failure. An unfinished or unusual run on the head leaves its identity unknown. The reader verifies every failed check before considering up to five jobs in a fixed order, and compares the chosen job with the base commit, where the merge queue's own run counts if there is one. The job must have passed there, or never have run or been skipped; then `passed` is absent. A failure of the target branch itself (`preferNewFailure`) needs the passing execution and leaves two runs unknown.
- `firstParent(repo, revision)` returns the first parent SHA or null. With `preferNewFailure`, the reader skips jobs that failed before and prefers a repeated failure over the first new one.
- With an optional second argument `observe(head, base)`, the reader also verifies earlier attempts of the chosen job and includes `checkRunId` on `base_failed`. On success it calls the observer once with the head executions newest first and the one effective base execution. Each includes the exact job name and conclusion. A partial rerun that omitted the job contributes no execution.
- One deadline of four times `timeoutMs` covers the read. An authentication rejection can restart it once within that deadline. Shared App token minting and revocation have their own request timeouts. The log request may redirect once over HTTPS, anonymously, to a log storage host that GitHub's `/meta` lists by its exact name for Actions. The reader screens both forms of the redirect address for the raw or encoded login before following it. The download is limited to 8 MiB.
- The reader checks the original bytes, cleaned text, unescaped names and JSON extract against the login, both forms of the signed address and caller-supplied `checkLogs.protectedValues()` with the platform's exact scanner. A caller supplies an address as `{ email: address }` to compare ASCII letters without regard to case. The values may be read asynchronously. Each input must also pass `checkLogs.clean(bytes, signal)` under the same deadline. A match or scan failure withholds the entire extract. Only a successful read of a public repository returns `publicVisibility: true`. The extract names up to ten other failures and counts the rest in `omitted`.
- `probePr` and `probeMerge` compare the PR or merged commit with the approval. An absence is `authoritative` only after a read of the pull request itself or of every page of the list, never after a 404. The manifest declares 5 minutes for `git_push`, `open_pr` and `merge` as the time after which that is proof. A pull request or a merge leaves within two minutes of its call or not at all. A push can land later, because Git can outlive its host. Its lease allows no second effect, but the approved commit can then be left on its branch, so only the owner of the branch may rely on the time. An update stays `never`.
- `getPr`, `listPrReviews` and `listPrComments` return numeric account IDs. Who made a later edit stays unknown.
- `verifyPocBranchProtection` reports `enforced` only for a required check without bypass and the exact active guard workflow on the default branch. GitHub binds the required check only to its name and the Actions app. The audit covers the default branch. The factory refuses workflow changes in every commit it pushes to `poc/*`, but a push outside the factory can still introduce a job with the same name. GitHub counts a skipped required check as passed, so the guard must have no job conditions, job dependencies or trigger filters that can skip it. The factory independently refuses to merge a pull request from a `poc/*` branch.
- `judgeChecks` is the port's own function, passed on for a stand-in of this host in a test.
- Tests can supply `gitExec` of type `GitExec`.
  The executor receives the scoped environment, arguments, working directory, timeout and abort signal.
  It must stop on cancellation and resolve only after Git exits.
  Both text readers accept that same executor as their last argument.
  Tests can build a `GitExec` with `gitExecutor(spawn)` or a `GhExec` with `ghExecutor(run)` to check the default executors with in-memory stand-ins.
- REST uses HTTPS except for local tests. Tests can inject the HTTP transport and clock. Errors omit upstream text and credentials.
- `liveFacts(target)` reads fresh repository state. A known fact requires evidence for the requested repository and commit. Absence requires access proof with the same token. Repository roles alone cannot establish hook or administration permissions.
- `base_ref` tells where the target branch is, also when `headIncludesBase` is unknown because the mirror lacks that commit.
- `checks_on_head` is unknown with `unverified_404` if GitHub says that it has no such commit, as before the push. Any other failed read has another reason.
- `includesCommit(repo, branch, base, head)` compares two fixed commits on GitHub and returns null for an unknown result.
- `headIncludesBase` uses GitHub compare for pushed commits and checks the trusted mirror with the isolated Git runner when the commit is unpushed.
- All four effects declare outside reach and no live facts for reach.
  Delivery does not enumerate readers, hooks or installations and does not read workflows to predict jobs.
  The separate protection audit still reads the guard workflow.
- Webhooks require a valid signature over the original bytes. Unknown events are ignored only after verification.

## State

For repository GETs, each client keeps a bounded set of complete JSON answers in memory by credential and exact URL and reuses one only when GitHub confirms its ETag on that read.

The App caches one in-memory installation token per repository and permission set, private to the instance.
Concurrent callers share a mint.
Expiry or a rejected token invalidates that entry.
The login binding shares one in-memory token for at most a minute.
A read can refresh a rejected credential once.
The connector never replays a write.

Disposal cancels active Git and CLI commands, waits for exit and temporary directory cleanup, drops the cache and attempts revocation only for App tokens. Cleanup errors leave the Git outcome unchanged.

The host handles signals and calls `await host.dispose()` during shutdown. The connector installs no SIGTERM, SIGINT or SIGHUP handlers. While Git runs, the default runner registers a Node `exit` hook that synchronously kills all live Git process groups.

SIGKILL bypasses the exit hook. If the host is killed this way, Git can keep running until its own deadline or the network connection ends. The host's timeout no longer applies. Installation tokens have their own expiry. GitHub CLI controls the lifetime of the owner’s login.
