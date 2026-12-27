import assert from "node:assert/strict";
import { test } from "node:test";
import inventory from "../fixtures/valid/projects/InstanceProjects/projects-and-requests.json" with { type: "json" };
import input from "../fixtures/valid/projects/RequestProjectInput/docs.json" with { type: "json" };
import result from "../fixtures/valid/projects/RequestProjectResult/checking.json" with { type: "json" };
import { validateContract, validateRequestProjectInput, validateRequestProjectResult } from "../src/index.ts";

const list = (projects: unknown[], options: object = { acceptsProjects: true }) =>
  validateContract("urn:factory:projects:InstanceProjects:1", { ...options, projects }).ok;
const row = { name: "docs", state: "starting" };
const found = inventory.value.projects.find((project) => project.found)?.found;
assert.ok(found);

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
  assert.ok(list([{ ...row, found: { ...found, repository, team: { key: "_DOC", name: linearTeam } } }]));
  for (const address of ["a-/b", "a--b/c", "a/.git", "a/...git/", "a/b.git.GIT", "a/b//"]) {
    assert.ok(!validateRequestProjectInput({ ...input.value, repository: address }), address);
    assert.ok(!list([{ ...row, found: { ...found, repository: address } }]), address);
  }
  for (const name of [" Docs", "Docs\uFEFF", "A\u2029B", "A\ud800", `${linearTeam}!`]) {
    assert.ok(!validateRequestProjectInput({ ...input.value, linearTeam: name }));
    assert.ok(!list([{ ...row, found: { ...found, team: { key: "DOC", name } } }]));
  }
});

test("discovery reports a copied work type and no network hosts", () => {
  const accepts = (fields: object) => list([{ ...row, found: { ...found, ...fields } }]);
  assert.ok(accepts({ workType: "ticket" }));
  const invalid = [
    { repository: "acme/.." },
    { account: "not a login" },
    { baseBranch: "refs/heads/main" },
    { team: { key: "A B", name: "Docs" } },
    { model: "two words" },
    { workType: "two words" },
    { allowedHosts: ["docs.example.org"] },
    { skippedPaths: ["   "] },
    { skippedPaths: ["tools/\nrelease"] },
    { skippedPaths: undefined },
    { workType: undefined },
  ];
  assert.deepEqual(invalid.filter(accepts), []);
});

test("a conflict can identify an existing file without accepting it as a new project name", () => {
  const subject = "api_v2.yaml";
  assert.ok(!validateRequestProjectInput({ ...input.value, name: subject }));
  assert.ok(list([{ ...row, state: "refused", problem: { step: "checking", code: "team_in_use", subject } }]));
});

test("only the list includes later lifecycle states and a refusal names its problem", () => {
  for (const state of ["paused", "archived"]) {
    assert.ok(list([{ ...row, state }]));
    assert.ok(!validateRequestProjectResult({ ...result.value, state }));
  }
  assert.ok(!list([{ ...row, projectId: "project-1" }]));
  const refused = { ...row, state: "refused" };
  assert.ok(!list([refused]));
  const accepts = (code: string) => list([{ ...refused, problem: { step: "checking", code } }]);
  assert.ok(accepts("passthrough_on"));
  assert.ok(accepts("project_files_invalid"));
  assert.ok(!accepts("busy_update"));
});
