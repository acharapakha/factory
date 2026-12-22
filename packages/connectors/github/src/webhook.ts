import { createHmac, timingSafeEqual } from "node:crypto";
import {
  type CodeHostAuthorId,
  type CodeHostResult,
  type CodeHostWebhookEvent,
  GIT_OBJECT_ID,
  type PrReviewState,
  type WebhookVerifyInput,
} from "@acharapakha/factory-ports/code-host";
import { fail, ok, record, validRepo } from "./http.ts";
import type { GitHubAuthProvider } from "./index.ts";

const invalid = () => fail({ kind: "webhook_invalid", reason: "Invalid GitHub webhook" });
const text = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0;
const id = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value > 0;
const sha = (value: unknown): value is string => typeof value === "string" && GIT_OBJECT_ID.test(value);

function header(headers: WebhookVerifyInput["headers"], name: string) {
  const values = Object.entries(headers).filter(([key]) => key.toLowerCase() === name);
  const value = values[0]?.[1];
  return values.length === 1 && typeof value === "string" && /^[\w=-]+$/.test(value) ? value : undefined;
}

export function author(user: unknown): CodeHostAuthorId | null | undefined {
  if (user === null) return null;
  return record(user) && id(user.id) ? `github:user:${user.id}` : undefined;
}

export function reviewState(value: unknown): PrReviewState | undefined {
  if (!text(value)) return undefined;
  const state = value.toUpperCase();
  switch (state) {
    case "APPROVED":
    case "CHANGES_REQUESTED":
    case "COMMENTED":
    case "DISMISSED":
    case "PENDING":
      return state;
    default:
      return undefined;
  }
}

function normalize(kind: string, deliveryId: string, body: unknown): CodeHostWebhookEvent | undefined {
  if (!record(body)) return undefined;
  if (!["push", "pull_request", "pull_request_review", "issue_comment", "check_suite", "check_run"].includes(kind)) {
    return { kind: "ignored", event: kind, deliveryId };
  }
  const { repository, action, pull_request: pr } = body;
  if (!record(repository) || !record(repository.owner) || !text(repository.owner.login) || !text(repository.name))
    return undefined;
  if (!validRepo(repository.owner.login, repository.name)) return undefined;
  const common = { deliveryId, repo: { owner: repository.owner.login, name: repository.name } };
  if (kind === "push") {
    const { ref, before, after, forced } = body;
    if (
      !text(ref) ||
      !/^refs\/(heads|tags)\/[^\s]+$/.test(ref) ||
      !sha(before) ||
      !sha(after) ||
      before.length !== after.length ||
      (/^0+$/.test(before) && /^0+$/.test(after)) ||
      typeof forced !== "boolean"
    )
      return undefined;
    return {
      kind,
      ...common,
      ref,
      beforeSha: /^0+$/.test(before) ? null : before,
      afterSha: /^0+$/.test(after) ? null : after,
      forced,
    };
  }
  if (!text(action)) return undefined;
  switch (kind) {
    case "pull_request": {
      if (
        !record(pr) ||
        !id(pr.number) ||
        (body.number !== undefined && body.number !== pr.number) ||
        (pr.state !== "open" && pr.state !== "closed") ||
        typeof pr.merged !== "boolean" ||
        !record(pr.head) ||
        !text(pr.head.ref) ||
        !sha(pr.head.sha) ||
        !record(pr.base) ||
        !text(pr.base.ref)
      )
        return undefined;
      return {
        kind,
        ...common,
        action,
        prNumber: pr.number,
        state: pr.state,
        merged: pr.merged,
        headRef: pr.head.ref,
        headSha: pr.head.sha,
        baseRef: pr.base.ref,
      };
    }
    case "pull_request_review": {
      const { review } = body;
      if (!record(pr) || !id(pr.number) || !record(review) || !id(review.id)) return undefined;
      const state = reviewState(review.state);
      const authorId = author(review.user);
      const submittedAt = review.submitted_at;
      if (
        !state ||
        authorId === undefined ||
        (submittedAt !== null && (!text(submittedAt) || !Number.isFinite(Date.parse(submittedAt))))
      )
        return undefined;
      return {
        kind,
        ...common,
        action,
        prNumber: pr.number,
        reviewId: String(review.id),
        state,
        authorId,
        submittedAt,
      };
    }
    case "issue_comment": {
      const { issue, comment } = body;
      if (!record(issue) || !id(issue.number) || !record(comment) || !id(comment.id)) return undefined;
      const authorId = author(comment.user);
      if (authorId === undefined || (issue.pull_request !== undefined && !record(issue.pull_request))) return undefined;
      return {
        kind,
        ...common,
        action,
        issueNumber: issue.number,
        isPullRequest: issue.pull_request !== undefined,
        commentId: String(comment.id),
        authorId,
      };
    }
    case "check_suite":
    case "check_run": {
      const check = body[kind];
      if (
        !record(check) ||
        !sha(check.head_sha) ||
        !text(check.status) ||
        (check.conclusion !== null && !text(check.conclusion))
      )
        return undefined;
      const fields = { ...common, action, headSha: check.head_sha, status: check.status, conclusion: check.conclusion };
      if (kind === "check_suite") return { kind, ...fields };
      return text(check.name) ? { kind, ...fields, name: check.name } : undefined;
    }
  }
}

export async function verifyWebhook(
  auth: Pick<GitHubAuthProvider, "getWebhookSecret">,
  input: WebhookVerifyInput,
): Promise<CodeHostResult<CodeHostWebhookEvent>> {
  try {
    const signature = header(input.headers, "x-hub-signature-256");
    const event = header(input.headers, "x-github-event");
    const delivery = header(input.headers, "x-github-delivery");
    if (!signature || !/^sha256=[a-f0-9]{64}$/.test(signature) || !event || !delivery || !auth.getWebhookSecret)
      return invalid();
    const bytes = Buffer.from(input.rawBody);
    const secret = (await auth.getWebhookSecret()).reveal();
    if (!secret.length) return invalid();
    const expected = createHmac("sha256", secret).update(bytes).digest();
    if (!timingSafeEqual(expected, Buffer.from(signature.slice(7), "hex"))) return invalid();
    const body: unknown = JSON.parse(new TextDecoder("utf8", { fatal: true }).decode(bytes));
    const result = normalize(event, delivery, body);
    return result ? ok(result) : invalid();
  } catch {
    return invalid();
  }
}
