// The command line may import no feature, so only here can its words meet the reasons of the workflow.
import { describe, expect, it } from "bun:test";
import { acceptMissingReason, missingWorkflowCommand, reasonText } from "../packages/contracts/src/words/index.ts";
import { END_REASONS } from "../packages/features/pipeline/src/workflows/index.ts";
import { WORK_TYPE_MISMATCH } from "../packages/platform-db/src/repositories/intakes.ts";
import {
  GONE_WHILE_SHIPPING,
  WORKFLOW_END_UNPROVEN,
  WORKFLOW_GONE,
  WORKFLOW_MISSING,
} from "../packages/platform-db/src/repositories/lost-items.ts";

describe("reason text", () => {
  // Why: the end of an item is often all the owner sees. A bare code would tell them nothing.
  it("every reason an item can end with has words for the owner", () => {
    expect(END_REASONS.filter((code) => reasonText(code) === code)).toStrictEqual([]);
  });

  // Why: a newer factory may send a detail or a whole code that the clients have never seen.
  it("the terminal and board explain known beginnings and keep the full reason code", () => {
    for (const [code, text] of [
      ["ci_failed:unit:linux", "CI failed. Nothing was merged."],
      ["dispatch_new", "The factory does not know whether a step of shipping was sent. Check the repository."],
      ["operation_new", "A step of shipping was refused, or its result could not be proved. Check the repository."],
      ["ship_plan_new", "The plan for shipping was not usable."],
      ["plan_rejected_new:detail", "The plan for the work was not usable."],
      ["route_to_new", "The plan leads to something that is not supported yet."],
    ] as const) {
      expect(reasonText(code)).toBe(`${text} (${code})`);
    }
    for (const code of ["unknown_reason", "new:dispatch_new", "constructor"]) {
      expect(reasonText(code)).toBe(code);
    }
  });

  // A failure after shipping needs a link back to its evidence.
  it("a failed check after the merge names the check and where to look", () => {
    expect(reasonText("main_repair:unit")).toMatch(/merged.*broke.*check.*repair is under way.*unit/);
    expect(reasonText("main_red:unit:repair-example")).toMatch(/merged.*main_red:unit:repair-example/);
    expect(reasonText("main_red:unit")).toMatch(/change is merged.*check failed on the target branch.*main_red:unit/);
    expect(reasonText("main_red_before:unit")).toMatch(
      /change is merged.*check was already failing on the target branch before this change.*main_red_before:unit/,
    );
    expect(reasonText("main_red_once:unit")).toMatch(
      /change is merged.*check failed only once on the target branch.*chance.*Run it again there.*main_red_once:unit/,
    );
    expect(reasonText("main_unverified")).toMatch(/change is merged.*target branch.*two hours/);
  });

  // A provider change can be blocked by policy or capacity and requires different remedies.
  it("the owner sees both reasons automatic provider switching can stop", () => {
    const words = reasonText("run_needs_another_provider");
    expect(words).toMatch(/no other provider could take over.*or.*limit.*automatic switches/i);
  });

  // A later pass may already have updated the pull request before the target branch moved.
  it("a move after a push tells the owner to review the pull request", () => {
    const words = reasonText("base_moved_after_push");
    expect(words).toMatch(
      /moved after a push\. Nothing was merged\. Review the pull request before starting the ticket again\./,
    );
  });

  // Setup refuses a changed project file while a ticket is open. Each new start has its own spending record.
  it("spending stops explain when the owner can apply a higher limit", () => {
    const words = reasonText("spend_limit");
    expect(words).toMatch(/factory spend.*no tickets are open.*higher limit.*start the ticket again/i);
  });

  // An unknown price should not be mistaken for missing usage.
  it("an unknown cost distinguishes missing reports from missing prices", () => {
    const words = reasonText("spend_unknown");
    expect(words).toMatch(/factory spend.*missing.*start the ticket again.*price.*token limit/i);
  });

  // Why: the owner needs to know which part of the run the factory could not check.
  it("a journal outage explains the missing end of the last turn", () => {
    const words = reasonText("journal_unread");
    expect(words).toMatch(/five minutes.*could not read.*last turn/i);
  });

  // Why: these come from the relay when no workflow is left, so the list above does not hold them.
  it("the end of an item without a workflow has words, and names the operation that was sent", () => {
    expect(reasonText(WORKFLOW_GONE)).not.toBe(WORKFLOW_GONE);
    expect(reasonText(WORKFLOW_MISSING)).toMatch(/server and namespace.*may still run/);
    const expected = `node apps/cli/src/main.ts --project p cancel i "${acceptMissingReason("i")}" --revision 2`;
    expect(missingWorkflowCommand("p", "i", "2")).toBe(expected);
    expect(reasonText(`${WORKFLOW_END_UNPROVEN}:operation-1`)).toMatch(/may still.*repository.*operation-1/);
    expect(reasonText(`${GONE_WHILE_SHIPPING}:operation-1`)).toMatch(/may be merged.*operation-1/);
  });

  // Why: the source repeats these two texts, and an edit of only some copies would give the same cause different advice.
  it("details with the same cause share one text", () => {
    // The sentence ends with its code, which differs.
    const shared = (...details: string[]) =>
      new Set(details.map((detail) => reasonText(`program_mismatch:${detail}`).replace(/ \([^()]*\)$/, ""))).size;
    expect(
      shared(
        "hook_ran",
        "commands_or_skills_loaded",
        "permission_mode_mismatch",
        "tool_server_mismatch",
        "tool_list_mismatch",
      ),
    ).toBe(1);
    expect(
      shared("program_version_mismatch", "program_version_unknown", "host_tool_answered", "subagent_started"),
    ).toBe(1);
  });

  // Why: each of these asks something else of the owner, and only the detail tells them apart.
  it("a program that doesn't fit gets the advice for what was seen", () => {
    for (const [detail, advice] of [
      ["frame_after_result", /Update the factory/],
      ["hook_ran", /Setting sources/],
      ["host_tool_answered", /Start the factory again/],
    ] as const)
      expect(reasonText(`program_mismatch:${detail}`)).toMatch(advice);
  });

  // Why: the owner can still finish open work while new starts are closed.
  it("a drain refusal explains what can continue on both clients", () => {
    const words = reasonText("admission_draining");
    expect(words).toMatch(/New starts are closed.*this project.*Existing work continues/);
  });

  // Why: a refused work-type selection must explain why the start was declined and name any open item under another type.
  it("every work-type refusal has words for the owner", () => {
    for (const code of ["review_weakened", "unsupported_work_type"]) expect(reasonText(code)).not.toBe(code);
    expect(reasonText(`${WORK_TYPE_MISMATCH}:item-1`)).toMatch(/another work type.*item-1/);
    const releaseMismatch = reasonText("work_type_release_mismatch");
    expect(releaseMismatch).toMatch(
      /open ticket finish or cancel it.*pnpm factory:up again.*activate the installed version/,
    );
    expect(releaseMismatch).not.toMatch(/selected work type/);
  });
});
