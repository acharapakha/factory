import assert from "node:assert/strict";
import { test } from "node:test";
import instanceApi from "../documents/openapi.instance.v1.json" with { type: "json" };
import inventory from "../fixtures/valid/projects/InstanceProjects/projects-and-requests.json" with { type: "json" };
import input from "../fixtures/valid/projects/RequestProjectInput/docs.json" with { type: "json" };
import {
  checkRules,
  validateContract,
  validateInstanceProjects,
  validateProjectRepository,
  validateProjectTeamName,
  validateRequestProjectInput,
} from "../src/index.ts";

const schemaId = "urn:factory:projects:InstanceProjects:1";
const list = (projects: unknown[], options: object = { acceptsProjects: true }) =>
  validateContract(schemaId, { ...options, projects }).ok;
const projectId = "a2fd46a4-4d4a-4a46-92c7-8fd5d76ff6fc";
const row = { name: "docs", state: "starting", projectId };
const { repository, linearTeam, requestId } = input.value;
const requested = { repository, linearTeam };
const request = { name: "docs", state: "checking", ...requested };
const found = inventory.value.projects.find((project) => project.found)?.found;
assert.ok(found);

// Why: the cross-project exception belongs to an instance inventory outside an explicit project scope.
test("instance inventory rules also apply without a schema context and inside facts", () => {
  const fact = (value: unknown) => ({ variant: "fact", factType: "projects", data: { schemaId, value } });
  assert.deepEqual(checkRules(inventory.value), []);
  assert.deepEqual(checkRules(fact(inventory.value)), []);
  assert.ok(checkRules({ inventory: inventory.value }).some(({ rule }) => rule === "ref-in-project"));
  assert.ok(checkRules(inventory.value, { projectId }).some(({ rule }) => rule === "ref-in-project"));
  const invalid = { acceptsProjects: false, projects: [{ ...request, state: "refused", projectId: "project-1" }] };
  const violations = (value: unknown) =>
    checkRules(value)
      .filter(({ rule }) => rule === "instance-projects")
      .map(({ path }) => path);
  const paths = ["/closedBecause", "/projects/0/projectId", "/projects/0/problem"];
  assert.deepEqual(violations(invalid), paths);
  assert.deepEqual(
    violations(fact(invalid)),
    paths.map((path) => `/data/value${path}`),
  );
});

test("only a closed queue gives a reason and it must give one", () => {
  assert.ok(list([]));
  for (const closedBecause of ["maintenance", "restart_needed", "launcher_gone"]) {
    assert.ok(list([], { acceptsProjects: false, closedBecause }));
    assert.ok(!list([], { acceptsProjects: true, closedBecause }));
  }
  assert.ok(!list([], { acceptsProjects: false }));
});

test("requests and discovery accept the same repository and Linear team spellings", () => {
  const repository = `https://github.com/${"a".repeat(37)}-b/${"b".repeat(100)}.GiT/`;
  const linearTeam = `👩‍💻${"🛠".repeat(97)}`;
  assert.ok(validateRequestProjectInput({ ...input.value, repository, linearTeam }));
  assert.ok(list([{ ...row, ...requested, found: { ...found, repository, team: { key: "_DOC", name: linearTeam } } }]));
  for (const address of ["a-/b", "a--b/c", "a/.git", "a/...git/", "a/b.git.GIT", "a/b//"]) {
    assert.ok(!validateRequestProjectInput({ ...input.value, repository: address }), address);
    assert.ok(!list([{ ...row, ...requested, found: { ...found, repository: address } }]), address);
  }
  for (const name of [" Docs", "Docs\uFEFF", "A\u2029B", "A\ud800", `${linearTeam}!`]) {
    assert.ok(!validateRequestProjectInput({ ...input.value, linearTeam: name }));
    assert.ok(!list([{ ...row, ...requested, found: { ...found, team: { key: "DOC", name } } }]));
  }
});

test("discovery reports copied effort and work type and no network hosts", () => {
  const accepts = (fields: object) => list([{ ...row, ...requested, found: { ...found, ...fields } }]);
  assert.ok(accepts({ workType: "ticket", effort: "medium" }));
  const invalid = [
    { repository: "acme/.." },
    { account: "not a login" },
    { baseBranch: "refs/heads/main" },
    { team: { key: "A B", name: "Docs" } },
    { model: "two words" },
    { effort: "two words" },
    { effort: undefined },
    { workType: "two words" },
    { allowedHosts: ["docs.example.org"] },
    { skippedPaths: ["   "] },
    { skippedPaths: ["tools/\nrelease"] },
    { skippedPaths: undefined },
    { workType: undefined },
  ];
  assert.deepEqual(invalid.filter(accepts), []);
});

test("conflicts identify the other project by name", () => {
  for (const code of ["name_in_use", "repository_in_use", "team_in_use"]) {
    const refused = { ...request, state: "refused" };
    const problem = { step: "checking", code };
    assert.ok(list([{ ...refused, problem: { ...problem, subject: "factory" } }]));
    // The caller may not see the project that has the repository or team. The name is what they asked for.
    assert.equal(list([{ ...refused, problem }]), code !== "name_in_use");
    assert.ok(!list([{ ...refused, problem: { ...problem, subject: "api_v2.yaml" } }]));
  }
});

test("only refused, down and setting-up rows can carry their applicable problem", () => {
  const accepts = (state: string, code: string, step = "checking", extra = {}) =>
    list([{ ...row, ...requested, state, problem: { step, code, ...extra } }]);
  assert.ok(accepts("setting_up", "database_unavailable"));
  assert.ok(accepts("down", "name_in_use", "checking", { subject: "factory" }));
  assert.ok(accepts("down", "setup_failed", "repository_copy"));
  assert.ok(accepts("refused", "setup_failed"));
  assert.ok(!accepts("down", "setup_failed"));
  assert.ok(!accepts("down", "team_not_found"));
  assert.ok(!accepts("setting_up", "setup_failed"));
  assert.ok(!accepts("refused", "database_unavailable"));
  // A code that the rules don't know would pass here.
  for (const code of instanceApi.components.schemas.ProjectRequestProblemCode_v1["x-extensible-enum"])
    assert.ok(!accepts("ready", code), code);
  for (const state of ["checking", "starting", "ready", "paused", "archived"])
    assert.ok(!accepts(state, "repository_not_found"), state);
});

// Why: work without a ticket has only an ID of the factory's own, which nobody can look up in the tracker.
test("a ticket in the way is named by its key only", () => {
  const accepts = (ticket: string) =>
    list([{ ...request, state: "refused", problem: { step: "checking", code: "ticket_open", ticket } }]);
  assert.ok(accepts("DOC-12"));
  assert.ok(!accepts(projectId));
});

test("addressable projects require UUIDs and the list cannot repeat either ID", () => {
  for (const state of ["setting_up", "starting", "ready", "down", "paused", "archived"]) {
    assert.ok(!list([{ ...request, state }]), state);
    assert.ok(list([{ ...request, state, projectId }]), state);
  }
  assert.ok(!list([row, { ...row, name: "other" }]));
  assert.ok(
    !list([
      { ...request, requestId },
      { ...request, requestId, name: "other" },
    ]),
  );
  assert.ok(list([request, { ...request, name: "other" }]));
});

// A project's file knows its teams only by their IDs, so a request to change it can't name one.
test("a request gives both its submitted repository and team, or only the project that it changes", () => {
  assert.ok(list([request]));
  const change = { name: "docs", state: "checking", projectId, changeOf: projectId };
  const refused = { name: "docs", state: "refused", problem: { step: "checking", code: "ticket_open" } };
  // A project can have refused changes beside the one that is under way.
  assert.ok(list([change, { ...refused, changeOf: projectId }, { ...refused, changeOf: projectId }]));
  assert.ok(!list([{ ...change, changeOf: undefined }]));
  assert.ok(!list([refused]));
  assert.ok(!list([{ ...change, ...requested }]));
  assert.ok(!list([{ ...change, projectId: undefined }]));
  for (const state of ["ready", "down", "paused", "archived"]) assert.ok(!list([{ ...change, state }]), state);
  assert.ok(!list([{ ...change, changeOf: "51c046a4-4d4a-4a46-92c7-8fd5d76ff6fc" }]));
  assert.ok(!list([{ ...refused, projectId, changeOf: projectId }]));
  assert.ok(list([{ ...row, requestId }]));
  assert.ok(!list([{ ...request, linearTeam: undefined }]));
  assert.ok(!list([{ ...request, repository: undefined }]));
  assert.ok(!list([{ ...row, found }]));
});

test("ambiguity provides at least two distinct team keys and only team lookup problems can carry matches", () => {
  const docs = { key: "DOC", name: "Docs" };
  const other = { key: "DOCS", name: "Other Docs" };
  const accepts = (code: string, matches?: unknown[]) =>
    list([{ ...request, state: "refused", problem: { step: "checking", code, matches } }]);
  assert.ok(accepts("team_ambiguous", [docs, other]));
  assert.ok(accepts("team_not_found", [other]));
  assert.ok(!accepts("team_ambiguous"));
  assert.ok(!accepts("team_ambiguous", [docs]));
  assert.ok(!accepts("team_ambiguous", [docs, other, { ...other, key: docs.key }]));
  assert.ok(!accepts("repository_not_found", [other]));
});

// Why: allErrors runs the pattern after maxLength fails, so a length-only bound would still scan a long string.
test("discovery patterns bound the length they accept", () => {
  assert.match(instanceApi.components.schemas.ProjectRepository_v1.pattern, /\(\?!\.\{0,100\}/);
  assert.ok(!validateProjectRepository(`a/${"b".repeat(4096)}`));
  assert.ok(validateProjectRepository.errors?.some(({ keyword }) => keyword === "maxLength"));
  assert.ok(!validateProjectTeamName(`A${" ".repeat(4096)}B`));
  assert.ok(validateProjectTeamName.errors?.some(({ keyword }) => keyword === "pattern"));
  const withPath = (path: string) => ({
    acceptsProjects: true,
    projects: [{ ...row, ...requested, found: { ...found, skippedPaths: [path] } }],
  });
  assert.ok(validateInstanceProjects(withPath("é".repeat(1024))));
  assert.ok(!validateInstanceProjects(withPath("é".repeat(1025))));
  assert.ok(validateInstanceProjects.errors?.some(({ keyword }) => keyword === "pattern"));
});

test("the list includes later lifecycle states and a refusal names its problem", () => {
  for (const state of ["paused", "archived"]) assert.ok(list([{ ...row, state }]));
  assert.ok(!list([{ ...row, projectId: "project-1" }]));
  const refused = { ...request, state: "refused" };
  assert.ok(!list([refused]));
  const accepts = (code: string) => list([{ ...refused, problem: { step: "checking", code } }]);
  assert.ok(accepts("passthrough_on"));
  assert.ok(accepts("project_files_invalid"));
});
