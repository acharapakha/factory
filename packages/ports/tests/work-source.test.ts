// Black-box tests for `ports/work-source` and its conformance suite against an in-memory stub and faulty connectors.

import { describe, expect, it } from "bun:test";
import {
  MARKER_KEY,
  UUID_V4,
  WORK_SOURCE_EFFECT_CLASSES,
  WORKFLOW_STATE_CATEGORIES,
} from "@acharapakha/factory-ports/work-source";
import {
  type OpenWorkSource,
  workSourceFullCases,
  workSourceFullConformance,
} from "@acharapakha/factory-ports/work-source/conformance";
import { openInMemoryWorkSource, type StubFault, type StubOptions } from "./fixtures/work-source-stub.ts";

const LIMITED_TOOL: StubOptions = { limitedTool: true, clientSuppliedIds: false, perRevisionAuthor: false };

async function runSuiteAgainst(open: OpenWorkSource): Promise<{ readonly failedCases: readonly string[] }> {
  const failedCases: string[] = [];
  for (const candidate of workSourceFullCases(open)) {
    try {
      await candidate.run();
    } catch {
      failedCases.push(candidate.name);
    }
  }
  return { failedCases };
}

describe("work source", () => {
  // Why: callers and connectors share one lowercase RFC 9562 UUIDv4 grammar, safe marker-key grammar, seven workflow categories and five effect classes.
  it("work-source exports exact lowercase UUIDv4, safe marker-key grammars and closed category sets", () => {
    expect(UUID_V4.test("3f29a8d4-7c1e-4b9a-9e21-5d6f7a8b9c01")).toBeTruthy();
    expect(!UUID_V4.test("3F29A8D4-7C1E-4B9A-9E21-5D6F7A8B9C01"), "uppercase UUID must be rejected").toBeTruthy();
    expect(!UUID_V4.test("3f29a8d4-7c1e-5b9a-9e21-5d6f7a8b9c01"), "UUIDv5 must be rejected").toBeTruthy();
    expect(!UUID_V4.test("3f29a8d4-7c1e-4b9a-3e21-5d6f7a8b9c01"), "non-RFC9562 variant must be rejected").toBeTruthy();

    expect(MARKER_KEY.test("plan-1:node_2.rev-3")).toBeTruthy();
    expect(!MARKER_KEY.test("")).toBeTruthy();
    expect(!MARKER_KEY.test("spoof-->html")).toBeTruthy();
    expect(!MARKER_KEY.test("line\nbreak")).toBeTruthy();
    expect(!MARKER_KEY.test("bracket]close")).toBeTruthy();

    expect(WORKFLOW_STATE_CATEGORIES).toStrictEqual([
      "triage",
      "backlog",
      "unstarted",
      "started",
      "completed",
      "canceled",
      "duplicate",
    ]);
    expect(WORK_SOURCE_EFFECT_CLASSES).toStrictEqual([
      "work_source_create_issue",
      "work_source_update_issue",
      "work_source_update_status",
      "work_source_comment",
      "work_source_create_relation",
    ]);
  });

  workSourceFullConformance("in-memory-stub", openInMemoryWorkSource);

  workSourceFullConformance("polling-only-stub", (canaries) =>
    openInMemoryWorkSource(canaries, {
      webhooks: false,
      blockingRelations: false,
      clientSuppliedIds: false,
      milestones: false,
      perRevisionAuthor: false,
    }),
  );

  workSourceFullConformance("webhooks-only-stub", (canaries) =>
    openInMemoryWorkSource(canaries, { polling: false, milestones: false }),
  );

  workSourceFullConformance("limited-tool-stub", (canaries) => openInMemoryWorkSource(canaries, LIMITED_TOOL));

  describe("the conformance suite refuses faulty connectors", () => {
    const openWith =
      (fault: StubFault, options: StubOptions = {}): OpenWorkSource =>
      (canaries) =>
        openInMemoryWorkSource(canaries, { ...options, faults: [...(options.faults ?? []), fault] });

    // Why: a conformance case that passes a faulty connector guards nothing; each defective connector must fail the exact case that guards its invariant.
    const faultyConnectors: readonly {
      readonly fault: StubFault;
      readonly expectedCase: string;
      readonly options?: StubOptions;
    }[] = [
      { fault: "relation_replay_with_uuid_duplicates", expectedCase: "all five write operations" },
      { fault: "post_commit_forbidden_on_uuid_create", expectedCase: "all five write operations" },
      { fault: "post_commit_forbidden_on_update_issue", expectedCase: "all five write operations" },
      { fault: "post_commit_forbidden_on_update_status", expectedCase: "all five write operations" },
      { fault: "post_commit_forbidden_on_create_relation", expectedCase: "all five write operations" },
      { fault: "accepts_forged_comment_webhook", expectedCase: "two-stage webhook" },
      { fault: "authoritative_absent_on_missing_issue_state", expectedCase: "probe classifies" },
      { fault: "authoritative_absent_on_issue_state_transport_fault", expectedCase: "probe classifies" },
      { fault: "poll_comment_event_id_uses_created_at", expectedCase: "pollChanges drains" },
      { fault: "poll_drops_overlapping_issues", expectedCase: "pollChanges drains" },
      { fault: "poll_drops_later_comment_pages", expectedCase: "pollChanges drains" },
      { fault: "webhook_converts_issue_update_to_create", expectedCase: "two-stage webhook" },
      { fault: "probe_issue_state_ignores_rendered_update_status", expectedCase: "probe classifies" },
      { fault: "poll_attributes_all_comments_to_collaborator", expectedCase: "pollChanges drains" },
      { fault: "discards_milestones_while_advertising_support", expectedCase: "all five write operations" },
      { fault: "accepts_tampered_bytes_on_relation_webhook", expectedCase: "two-stage webhook" },
      { fault: "comment_replay_creates_duplicate", expectedCase: "all five write operations" },
      { fault: "create_issue_replay_duplicates_with_uuid", expectedCase: "all five write operations" },
      { fault: "probe_comment_returns_absent_on_transport_fault", expectedCase: "probe classifies" },
      { fault: "probe_relation_returns_absent_on_transport_fault", expectedCase: "probe classifies" },
      {
        fault: "silently_accepts_milestone_when_disabled",
        expectedCase: "all five write operations",
        options: { milestones: false },
      },
      { fault: "poll_drops_issue_priority_and_milestone", expectedCase: "pollChanges drains" },
      { fault: "webhook_mutates_comment_action_in_scope", expectedCase: "two-stage webhook" },
      { fault: "comment_markers_markdown_only", expectedCase: "all five write operations" },
      { fault: "update_issue_returns_old_receipt_on_partial_error", expectedCase: "all five write operations" },
      { fault: "probe_issue_returns_authoritative_absent_on_unauthenticated", expectedCase: "probe classifies" },
      { fault: "accepts_unsigned_issue_remove_webhook", expectedCase: "two-stage webhook" },
      { fault: "poll_uses_one_second_overlap", expectedCase: "pollChanges drains" },
      { fault: "create_issue_leaks_access_token_on_post_commit_error", expectedCase: "no operation leaks" },
      { fault: "probe_issue_state_ignores_update_issue_target_id", expectedCase: "probe classifies" },
      { fault: "queue_calls_every_dependency_open", expectedCase: "listQueue gives" },
      { fault: "queue_calls_cancelled_closed", expectedCase: "listQueue gives" },
      { fault: "queue_shows_foreign_tickets", expectedCase: "listQueue gives" },
      {
        fault: "sends_issue_again_after_lost_reply",
        expectedCase: "all five write operations",
        options: LIMITED_TOOL,
      },
    ];

    for (const entry of faultyConnectors) {
      // Why: each faulty connector violates one work-source contract rule and must fail the conformance case guarding it.
      it(`${entry.fault} is refused by ${entry.expectedCase}`, async () => {
        const { failedCases } = await runSuiteAgainst(openWith(entry.fault, entry.options));
        expect(
          failedCases.some((name) => name.includes(entry.expectedCase)),
          `expected ${entry.fault} to fail a case matching "${entry.expectedCase}", failed: ${JSON.stringify(failedCases)}`,
        ).toBeTruthy();
      });
    }
  });
});
