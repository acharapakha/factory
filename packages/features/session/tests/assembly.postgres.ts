import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { type TestContext, test } from "node:test";
import {
  type AssemblyReceipt,
  type AssemblyRefusal,
  type AssemblyRequest,
  type LaunchContent,
  validateCommonPackDefaults,
  validateItemId,
  validateRoleDefinition,
  validateSessionAssembly,
  validateToolCatalogueEntry,
  validateWorkTypePackEntry,
} from "@acharapakha/factory-contracts";
import { digest, digestBytes, verifyLaunchContent, verifyReviewAnswer } from "@acharapakha/factory-contracts/digest";
import { filterAuthorizedTools } from "@acharapakha/factory-domain/policy";
import {
  fenceAttempt,
  openRepositories,
  recordItemManifest,
  recordItemTransition,
  recordRuntimeRelease,
  recordSettingsLayer,
  recordSnapshot,
  recordStageRuntime,
  revokeRuntimeRelease,
} from "@acharapakha/factory-platform-db";
import { aFence, aLogicalTurn, aRelease, resolveTestSettings, testRunRules } from "@acharapakha/factory-testkit";
import { liveProject } from "@acharapakha/factory-testkit/postgres";
import { parse } from "yaml";
import { type AssemblyHost, recordAssembly } from "../src/activities/index.ts";

const now = "2026-01-01T00:00:00.000Z";
const labels = { sensitive: false, untrusted: false, sSources: [], uSources: [] };
const packages = new URL("../../../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, packages), "utf8");
function checked<T>(value: unknown, valid: (value: unknown) => value is T): T {
  assert.ok(valid(value));
  return value;
}
const common = checked(parse(read("packs/pack-core/defaults/common.yaml")), validateCommonPackDefaults);
const lead = checked(parse(read("packs/pack-core/roles/lead.yaml")), validateRoleDefinition);
const ticket = checked(parse(read("packs/pack-ticket/work-types/ticket-first.yaml")), validateWorkTypePackEntry);
const validator = checked(parse(read("packs/pack-core/roles/validator.yaml")), validateRoleDefinition);
const withReview = checked(
  parse(read("packs/pack-ticket/work-types/ticket-with-review.yaml")),
  validateWorkTypePackEntry,
);
const loaded = (name: string) =>
  aRelease().manifest.components.find((c) => c.kind === "work_type_pack" && c.family === name)?.digest ?? assert.fail();
const packs = {
  common,
  roles: [lead, validator],
  workTypes: [ticket, withReview],
  digests: { core: loaded("core"), ticket: loaded("ticket") },
};
const { tools }: { tools: unknown[] } = JSON.parse(read("contracts/documents/mcp-catalogue.v1.json"));
const catalogue = tools.map((entry) => checked(entry, validateToolCatalogueEntry));
/** The gateway's handlers. The gateway refuses every other tool. */
const served = ["evidence_read", "get_work_context", "pipeline_read", "record_evidence"];
const unserved = [...new Set([...lead.tools, ...validator.tools])].map((name) => `tool:${name}`);
const skills = [
  ...new Set([
    ...common.commonSkills,
    ...lead.skills,
    ...validator.skills,
    ...ticket.stageBindings.flatMap((s) => s.skills),
  ]),
];
const workspace = { repository: "repo", baseRevision: "a".repeat(40) };

interface Facts {
  /** An earlier change that this attempt goes on from. */
  start?: { headRevision: string; journalId: string };
  model?: string;
  image?: string;
  skill?: string;
  deny?: readonly string[];
  servedTools?: readonly string[];
  /** The work type of the item and the stage it is in. */
  strict?: boolean;
  at?: readonly [workType: string, stageId: string];
}

/** A project with one item in its first stage. Only the named facts differ between two of them. */
async function setup(t: TestContext, facts: Facts = {}) {
  const { model = "model", image = "image", skill = "first", deny = unserved, servedTools = served } = facts;
  const [workType, stageId] = facts.at ?? [ticket.definition.typeId, "implement"];
  const { projectId, actor, options } = await liveProject("assembly");
  const db = openRepositories(options);
  t.after(() => db.close());
  const scope = await db.resolveScope(actor, projectId);
  assert.ok(scope.ok);
  const context = scope.value;
  const itemId = "ticket-7";
  assert.ok(validateItemId(itemId));
  const denied = skills.filter((name) => name !== "implement").map((name) => `skill:${name}`);
  await recordSettingsLayer(
    context,
    { workflowId: "setup", effectSeq: 0 },
    {
      layer: "project",
      subjectId: projectId,
      expectedRevision: 0,
      effectiveFrom: now,
      values: { "policy.hard_deny": [...deny, ...denied] },
    },
  );
  const release = aRelease({ image, skills: { implement: skill }, tools: [...served, ...lead.tools] });
  await recordRuntimeRelease(context, { workflowId: "setup", effectSeq: 1 }, release);
  const { components, manifestId: runtimeManifestRef } = release.manifest;
  const [workflowBuild, , pack] = components;
  assert.ok(workflowBuild && pack);
  await recordItemManifest(
    context,
    { projectId, itemId, admissionId: "admission", workType, riskRef: "risk" },
    {
      projectId,
      itemId,
      manifestId: "manifest",
      admittedReleaseRef: release.releaseId,
      workflowBuild,
      pack,
      effectiveWorkDefinitionRef: "work",
      contractMajors: {},
      cohort: { variant: "stable" },
      followPolicyRef: "pinned",
      admittedAt: now,
    },
  );
  // A fact from an unknown source has to carry the untrusted label.
  const untrusted = { ...labels, untrusted: true, uSources: ["source"] };
  const causation = { variant: "root", correlationId: "root" } as const;
  await recordItemTransition(
    context,
    {
      projectId,
      itemId,
      workflowId: `wi/${itemId}`,
      effectSeq: 1,
      fromState: "received",
      toState: "running",
      causation,
    },
    {
      expectedRevision: 0,
      workType,
      manifestId: "manifest",
      enter: { stageId, traversalId: "stage" },
    },
    {
      eventId: "started",
      contexts: [{ kind: "item", id: itemId }],
      labels: untrusted,
      provenance: {
        provenanceId: "source",
        sourceKind: "unknown",
        producer: actor,
        parentRefs: [],
        observedAt: now,
        labels: untrusted,
      },
      causation,
      servingBuild: "test",
    },
  );
  const profiles = { main: { provider: "claude", model, effort: "high", modelClass: "review" } } as const;
  const pinned = { "user.model_profiles.{id}": profiles };
  const snapshot = await recordSnapshot(
    context,
    {
      workflowId: "stage",
      effectSeq: 0,
      machineId: "mac",
      resolvedAt: now,
      labels,
      provenanceRef: "settings",
      user: { layer: "user", subjectId: "owner", revision: 1, values: pinned, hash: digest(pinned) },
    },
    { scope: { projectId, itemId, traversalId: "stage" }, applyPoint: "next_stage" },
    (layers) => {
      const settings = resolveTestSettings(layers);
      if (!facts.strict) return settings;
      return {
        ...settings,
        values: {
          ...settings.values,
          "project.bindings.{role}": { validator: { chain: ["main"], distinct_provider_from: "lead" } },
        },
      };
    },
  );
  await recordStageRuntime(
    context,
    {
      projectId,
      itemId,
      traversalId: "stage",
      itemManifestRef: "manifest",
      workflowId: `wi/${itemId}`,
      effectSeq: 2,
      trigger: { variant: "stage_entered" },
    },
    { stageRuntimeRef: "stage", settingsSnapshotRef: snapshot.snapshotRef.id, pinnedAt: now },
  );

  const files = new Map<string, unknown>();
  const current: { model: string; reviewed?: Awaited<ReturnType<AssemblyHost["reviewed"]>> } = { model };
  const host: AssemblyHost = {
    context,
    packs,
    catalogue,
    servedTools,
    workspace: async () => ({ ...workspace, ...(facts.start && { start: facts.start }) }),
    reviewed: async (id, traversalId) => (id === itemId && traversalId === "stage" ? current.reviewed : undefined),
    snapshot(identity, request) {
      assert.ok(request.scope.sessionId, "a deny stored for the session needs its ID");
      const profile = { provider: "claude", model: current.model, effort: "high", modelClass: "coding" } as const;
      const values = { "user.model_profiles.{id}": { main: profile } };
      return recordSnapshot(
        context,
        {
          ...identity,
          machineId: "mac",
          resolvedAt: now,
          labels,
          provenanceRef: "settings",
          user: { layer: "user", subjectId: "owner", revision: 1, values, hash: digest(values) },
        },
        request,
        resolveTestSettings,
      );
    },
    artifacts: {
      async put(project, bytes, expected) {
        const stored = digestBytes(bytes);
        assert.equal(project, projectId);
        assert.equal(stored, expected);
        files.set(stored, JSON.parse(Buffer.from(bytes).toString()));
        return { ok: true, value: { projectId: project, digest: stored, size: bytes.byteLength } };
      },
    },
  };
  const attempt = async (sessionId: string, attemptId = sessionId): Promise<AssemblyRequest> => {
    const { runId, attemptId: checked } = aFence({ runId: "run", attemptId });
    const fence = await fenceAttempt(
      context,
      { projectId, runId, variant: "new_attempt", attemptId: checked, requestId: attemptId },
      testRunRules,
    );
    return {
      projectId,
      itemId,
      traversalId: "stage",
      assignmentId: aLogicalTurn().assignmentId,
      fence,
      runtimeManifestRef,
      selectionRevision: 0,
      sessionId,
      provider: "claude",
      profileId: "main",
      roleMode: "default",
      purpose: "standard",
    };
  };
  return { context, host, files, current, attempt, assemble: recordAssembly(host).run };
}

function assembled(result: AssemblyReceipt | AssemblyRefusal) {
  assert.ok(!("refused" in result), JSON.stringify(result));
  return result;
}

// The host reads the content by its digest before it has a token, so the digest must follow every input it runs.
test("the same facts give the same launch digest, and another skill, model or image gives another", async (t) => {
  const { attempt, assemble, files } = await setup(t);
  const request = await attempt("session");
  const receipt = assembled(await assemble(request));
  files.clear();
  assert.deepEqual(await assemble(request), receipt);
  const expected: LaunchContent = {
    workspace,
    model: "model",
    effort: "high",
    sandboxImageDigest: aRelease().manifest.sandboxImage.digest,
    skills: [
      {
        skillId: "implement",
        digest: aRelease({ skills: { implement: "first" } }).manifest.skills[0]?.digest ?? assert.fail(),
      },
    ],
    rules: "",
  };
  const content = verifyLaunchContent(receipt, files.get(receipt.launchContentDigest));
  assert.ok(content);
  assert.deepEqual({ ...content, rules: "" }, expected);
  assert.match(content.rules, /Commit the finished change/);
  // The agent has no other source for the ID that get_work_context asks for.
  assert.deepEqual(content.rules.match(/Work item ID: [^ ]+\. /g), [`Work item ID: ${request.itemId}. `]);
  const assembly = files.get(receipt.assemblyDigest);
  assert.ok(validateSessionAssembly(assembly));
  assert.equal(assembly.profileId, "main");

  const launch = async (facts: Facts) => {
    const other = await setup(t, facts);
    return assembled(await other.assemble(await other.attempt("session"))).launchContentDigest;
  };
  assert.equal(await launch({}), receipt.launchContentDigest);
  for (const change of [{ model: "other" }, { image: "other" }, { skill: "other" }])
    assert.notEqual(await launch(change), receipt.launchContentDigest, JSON.stringify(change));
});

// Why: an agent that isn't told of its earlier change does the ticket twice, and one that quotes the owner's note publishes it.
test("a second attempt is told where its earlier change is, and to keep the owner's words to itself", async (t) => {
  const start = { headRevision: "b".repeat(40), journalId: `journal-${"0".repeat(64)}` };
  const { attempt, assemble, files } = await setup(t, { start });
  const receipt = assembled(await assemble(await attempt("session")));
  const content = verifyLaunchContent(receipt, files.get(receipt.launchContentDigest));
  assert.deepEqual(content?.workspace, { ...workspace, start });
  assert.match(content.rules, new RegExp(`git diff ${workspace.baseRevision} HEAD`));
  assert.match(content.rules, /Don't quote it or speak of it in a commit message/);
});

// Why: the reviewer gets the commit that would be shipped and nothing that the writer said about it.
test("a review is assembled for the finished change, without a tool, and not at all without one", async (t) => {
  const { attempt, assemble, files, current } = await setup(t, { at: [withReview.definition.typeId, "review"] });
  await assert.rejects(assemble(await attempt("early")), /no finished change/);
  const review = {
    baseRevision: workspace.baseRevision,
    diffDigest: digest("diff"),
    journalId: `journal-${"c".repeat(64)}`,
  };
  const head = "b".repeat(40);
  current.reviewed = { writerProvider: "claude", workspace: { repository: "repo", baseRevision: head }, review };
  const receipt = assembled(await assemble(await attempt("session")));
  const content = verifyLaunchContent(receipt, files.get(receipt.launchContentDigest));
  assert.ok(content);
  assert.deepEqual([content.workspace, content.review, content.skills], [current.reviewed.workspace, review, []]);
  const assembly = files.get(receipt.assemblyDigest);
  assert.ok(validateSessionAssembly(assembly));
  assert.deepEqual(filterAuthorizedTools(assembly, { hardDeny: [] }, catalogue, new Set(served)), {
    ok: true,
    value: [],
  });
  assert.doesNotMatch(content.rules, /Commit the finished change|get_work_context/);
  const pins = `${review.baseRevision} ${head}`;
  for (const command of [`git diff ${pins}`, `git diff --stat ${pins}`, `git diff ${pins} -- PATH`])
    assert.ok(content.rules.split("\n").includes(command), command);
  // The example in the rules is itself a valid answer, or an agent that follows it would never give one.
  const example = content.rules.split("\n").find((line) => line.startsWith("{"));
  assert.ok(verifyReviewAnswer(content, JSON.parse(example ?? "")));
  const codes = content.rules.match(/\b[a-z]+(_[a-z]+)+\b/g) ?? [];
  const reason = (code: string) => ({ code, text: "Why.", paths: [] });
  const known = (code: string) =>
    verifyReviewAnswer(content, { ...JSON.parse(example ?? ""), answer: "ask_owner", reasons: [reason(code)] });
  assert.equal([...new Set([...codes, "unsure"])].filter(known).length, 8);
});

// A tool the gateway drops in silence, or one the host's check doesn't expect, would leave the agent without it.
test("the tools of a session are exactly those the gateway serves, and any other is refused", async (t) => {
  const { attempt, assemble, files } = await setup(t);
  const assembly = files.get(assembled(await assemble(await attempt("session"))).assemblyDigest);
  assert.ok(validateSessionAssembly(assembly));
  const names = assembly.resolvedComponents.filter(({ kind }) => kind === "tool").map(({ family }) => family);
  assert.deepEqual(names.toSorted(), served);
  const offered = filterAuthorizedTools(assembly, { hardDeny: [] }, catalogue, new Set(served));
  assert.deepEqual(offered, { ok: true, value: served });

  const missing = (tool: string) => ({ variant: "missing_tool_entry", tool });
  const open = await setup(t, { deny: [] });
  const refused = { refused: true, errors: lead.tools.toSorted().map(missing) };
  const request = await open.attempt("session");
  assert.deepEqual(await open.assemble(request), refused);
  assert.deepEqual(await open.assemble(request), refused);
  assert.equal(open.files.size, 0);
  const fewer = await setup(t, { servedTools: served.slice(1) });
  assert.deepEqual(await fewer.assemble(await fewer.attempt("session")), {
    refused: true,
    errors: [missing("evidence_read")],
  });
});

// A resumed session holds files made from the first assembly, and a revocation has to stop it all the same.
test("a resumed session keeps its first assembly until the release is revoked", async (t) => {
  const { attempt, assemble, context, current, files } = await setup(t);
  const receipt = assembled(await assemble(await attempt("session")));
  const { assemblyDigest: resumeFromDigest, launchContentDigest } = receipt;
  current.model = "changed";
  const second = await attempt("session", "second");
  const resumed = assembled(await assemble({ ...second, resumeFromDigest }));
  assert.deepEqual(resumed, { ...receipt, attemptId: second.fence.attemptId, generation: second.fence.generation });
  assert.notEqual(assembled(await assemble(await attempt("fresh"))).launchContentDigest, launchContentDigest);

  await assert.rejects(assemble(second), /attempt_superseded/);
  const unknown = { ...(await attempt("unknown")), resumeFromDigest };
  await assert.rejects(assemble(unknown), /never assembled/);

  await revokeRuntimeRelease(
    context,
    { workflowId: "revoke", effectSeq: 0 },
    { releaseId: "first", reason: "unsafe", revokedAt: now },
  );
  files.clear();
  const variants = async (request: AssemblyRequest) => {
    const result = await assemble(request);
    assert.ok("refused" in result);
    return result.errors.map(({ variant }) => variant);
  };
  assert.deepEqual(await variants(await attempt("late")), ["revoked_component"]);
  assert.deepEqual(await variants({ ...(await attempt("session", "third")), resumeFromDigest }), ["runtime_revoked"]);
  assert.equal(files.size, 0);
});

// A revocation between the check and the write would still start a session on the revoked release.
test("a release revoked during the assembly gives no session", async (t) => {
  const { attempt, context, host, files } = await setup(t);
  const { run } = recordAssembly({
    ...host,
    async snapshot(identity, request) {
      const revocation = { releaseId: "first", reason: "unsafe", revokedAt: now };
      await revokeRuntimeRelease(context, { workflowId: "revoke", effectSeq: 0 }, revocation);
      return host.snapshot(identity, request);
    },
  });
  await assert.rejects(run(await attempt("session")), { type: "runtime_revoked" });
  assert.equal(files.size, 0);
});

// The rules come from the loaded packs, so other packs would give a pinned item other instructions.
test("packs other than those of the pinned release are refused by name", async (t) => {
  const { attempt, host } = await setup(t);
  const other = digest("other");
  const { run } = recordAssembly({ ...host, packs: { ...packs, digests: { ...packs.digests, core: other } } });
  await assert.rejects(run(await attempt("session")), (error) => {
    assert.ok(error instanceof Error && "type" in error && error.type === "invalid_request");
    assert.ok(error.message.includes(other) && error.message.includes(packs.digests.core));
    return true;
  });
});

// A fresh session snapshot without the stage restriction must never weaken it, including on an exact launch.
test("assembly rechecks the pinned review binding against the finished change", async (t) => {
  const { attempt, assemble, current, files } = await setup(t, {
    at: [withReview.definition.typeId, "review"],
    strict: true,
  });
  current.reviewed = {
    writerProvider: "claude",
    workspace: { repository: "repo", baseRevision: "b".repeat(40) },
    review: {
      baseRevision: workspace.baseRevision,
      diffDigest: digest("diff"),
      journalId: `journal-${"c".repeat(64)}`,
    },
  };
  assert.deepEqual(await assemble(await attempt("same")), {
    refused: true,
    errors: [{ variant: "provider_independence_unproven", role: "lead" }],
  });
  assert.equal(files.size, 0);
  current.reviewed.writerProvider = "codex";
  assembled(await assemble(await attempt("different")));
});
