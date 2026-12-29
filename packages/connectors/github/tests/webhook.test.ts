import { describe, expect, it } from "bun:test";
import { createHmac } from "node:crypto";
import { githubCodeHost } from "@acharapakha/factory-connectors/github";
import type { WebhookVerifyInput } from "@acharapakha/factory-ports/code-host";

const key = "synthetic-webhook-canary";
const options = {
  appId: "12",
  installationId: "34",
  auth: {
    getPrivateKey: async () => {
      throw new Error("unexpected key read");
    },
    getWebhookSecret: async () => ({ reveal: () => Buffer.from(key), revealText: () => key }),
  },
};
const host = githubCodeHost(options);
const sha = "a".repeat(64);
const repository = { owner: { login: "octo" }, name: "widget" };
const common = { repo: { owner: "octo", name: "widget" }, deliveryId: "delivery-1" };
const action = "created";
const pr = { number: 1, state: "open", merged: false, head: { ref: "topic", sha }, base: { ref: "main" } };
const check = { head_sha: sha, status: "completed", conclusion: "success" };
const push = { ref: "refs/heads/topic", before: "0".repeat(64), after: sha, forced: false };
function signed(event: string, body: unknown): WebhookVerifyInput {
  const rawBody = Buffer.from(JSON.stringify(body, null, 2));
  return {
    rawBody,
    headers: {
      "X-GitHub-Event": event,
      "x-github-delivery": "delivery-1",
      "X-Hub-Signature-256": `sha256=${createHmac("sha256", key).update(rawBody).digest("hex")}`,
    },
  };
}

describe("webhook", () => {
  // Why: only authenticated, normalized observations may reach callers, regardless of extra payload fields.
  it("maps all subscribed events and ignores other signed deliveries", async () => {
    const examples = [
      ["push", push, { ref: push.ref, beforeSha: null, afterSha: sha, forced: false }],
      [
        "pull_request",
        { number: 1, pull_request: pr },
        { action, prNumber: 1, state: "open", merged: false, headRef: "topic", headSha: sha, baseRef: "main" },
      ],
      [
        "pull_request_review",
        { pull_request: pr, review: { id: 2, state: "approved", user: { id: 3 }, submitted_at: null } },
        { action, prNumber: 1, reviewId: "2", authorId: "github:user:3", state: "APPROVED", submittedAt: null },
      ],
      [
        "issue_comment",
        { issue: { number: 4, pull_request: {} }, comment: { id: 5, user: null } },
        { action, issueNumber: 4, isPullRequest: true, commentId: "5", authorId: null },
      ],
      ["check_suite", { check_suite: check }, { action, headSha: sha, status: "completed", conclusion: "success" }],
      [
        "check_run",
        { check_run: { ...check, name: "build" } },
        { action, headSha: sha, name: "build", status: "completed", conclusion: "success" },
      ],
    ] as const;
    for (const [kind, fields, expected] of examples) {
      const input = signed(kind, { repository, action, ...fields });
      expect<unknown>(await host.verifyWebhook(input)).toStrictEqual({
        ok: true,
        value: { kind, ...common, ...expected },
      });
    }
    const input = signed("ping", {});
    expect(await host.verifyWebhook({ ...input, rawBody: Buffer.from(input.rawBody).toString() })).toStrictEqual({
      ok: true,
      value: { kind: "ignored", event: "ping", deliveryId: "delivery-1" },
    });
  });

  // Why: even ignored events require one unambiguous signature over the exact original bytes.
  it("refuses tampering, malformed or repeated headers and absent or failing secret providers", async () => {
    const input = signed("ping", {});
    const signature = "X-Hub-Signature-256";
    for (const headers of [
      { [signature]: undefined },
      { [signature]: "sha1=1234" },
      { [signature]: "sha256=12" },
      { [signature]: `sha256=${"0".repeat(64)}zz` },
      { [signature]: `sha256=${"0".repeat(64)}` },
      { "x-hub-signature-256": input.headers[signature] },
      { "X-GitHub-Event": ["ping", "push"] },
      { "x-github-delivery": undefined },
    ]) {
      const result = await host.verifyWebhook({ ...input, headers: { ...input.headers, ...headers } });
      if (!(!result.ok && result.error.kind === "webhook_invalid")) expect.unreachable();
    }
    const changed = await host.verifyWebhook({ ...input, rawBody: "{} " });
    if (!(!changed.ok && changed.error.kind === "webhook_invalid")) expect.unreachable();
    for (const auth of [
      { getPrivateKey: options.auth.getPrivateKey },
      {
        ...options.auth,
        getWebhookSecret: async () => {
          throw new Error(key);
        },
      },
    ]) {
      const result = await githubCodeHost({ ...options, auth }).verifyWebhook(input);
      if (!(!result.ok && result.error.kind === "webhook_invalid" && !JSON.stringify(result).includes(key)))
        expect.unreachable();
    }
  });

  // Why: authentic deliveries can still lack the evidence required by the port.
  it("rejects malformed signed payloads instead of guessing missing fields", async () => {
    for (const [event, data] of [
      ["push", { ...push, after: "invalid" }],
      ["push", { ...push, forced: 0 }],
      ["push", { ...push, ref: "refs/" }],
      ["push", { ...push, after: push.before }],
      ["push", { ...push, repository: { ...repository, name: ".." } }],
      ["pull_request", { pull_request: { ...pr, merged: null } }],
      ["issue_comment", { issue: { number: 1 }, comment: { id: 0, user: null } }],
      ["check_suite", { check_suite: { ...check, head_sha: null } }],
      ["check_run", { check_run: check }],
      [
        "pull_request_review",
        { pull_request: pr, review: { id: 1, state: "unknown", user: null, submitted_at: null } },
      ],
    ] as const) {
      const result = await host.verifyWebhook(signed(event, { repository, action, ...data }));
      if (!(!result.ok && result.error.kind === "webhook_invalid")) expect.unreachable();
    }
  });
});
