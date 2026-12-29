import type { CodeHostAuthorId, PrReviewState } from "@acharapakha/factory-ports/code-host";
import { record } from "./http.ts";

const text = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0;
const id = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value > 0;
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
