import assert from "node:assert/strict";
import { test } from "node:test";
import { githubReadGuide } from "@acharapakha/factory-connectors/github";

const repo = { owner: "example", name: "shop" };
const place = { hostname: "github.com", account: "reader", repo };
const recipe = { variant: "connector_setup", bindingRef: "github_read" } as const;

test("the login guide puts only validated repository names in the command", () => {
  for (const change of [
    { hostname: "other.example" },
    { account: "who\n" },
    { repo: { ...repo, owner: "org/path" } },
    { repo: { ...repo, name: "shop;exit" } },
  ])
    assert.equal(githubReadGuide({ ...place, ...change }), undefined);
  const reader = githubReadGuide(place);
  assert.ok(reader);
  assert.deepEqual(
    reader.guide.describe(recipe, reader.binding).actions.map((action) => action.variant === "command" && action.text),
    [
      "gh auth login --hostname github.com --web",
      "gh api --hostname github.com user --jq .login",
      "gh api --hostname github.com repos/example/shop --jq '.full_name, .permissions.pull'",
    ],
  );
});

test("each check reopens the login and distinguishes denied access from an unreadable answer", async () => {
  let login = place.account;
  let loads = 0;
  let reply = () => Response.json({ full_name: "example/shop", permissions: { pull: true } });
  const reader = githubReadGuide(place, {
    exec: async () => {
      loads++;
      return "private_value";
    },
    transport: async ({ url }) => (url.endsWith("/user") ? Response.json({ login }) : reply()),
  });
  assert.ok(reader);
  const check = () => reader.guide.observe(recipe, reader.binding);
  assert.equal((await check()).variant, "met");
  login = "other";
  assert.deepEqual(await check(), { variant: "unmet", diagnosis: [{ code: "oauth_token_rejected" }] });
  login = place.account;
  reply = () => Response.json({ full_name: "example/shop", permissions: { pull: false } });
  assert.deepEqual(await check(), {
    variant: "unmet",
    diagnosis: [{ code: "missing_permission", target: "contents:read" }],
  });
  reply = () => Response.json({ full_name: "else/shop", permissions: { pull: true } });
  assert.equal((await check()).variant, "unavailable");
  for (const [status, code] of [
    [404, "repository_not_accessible"],
    [403, "missing_permission"],
  ] as const) {
    reply = () => Response.json({ message: "private_value" }, { status });
    const result = await check();
    assert.ok(result.variant === "unmet");
    assert.equal(result.diagnosis[0]?.code, code);
    assert.doesNotMatch(JSON.stringify(result), /private_value/);
  }
  assert.equal(loads, 6);
});

test("a missing login needs the owner while a local CLI failure leaves access unknown", async () => {
  let failure: object = { code: 1, stderr: "no oauth token found for github.com account reader\n" };
  const reader = githubReadGuide(place, {
    exec: async () => {
      throw failure;
    },
    transport: async () => assert.fail("No token was available"),
  });
  assert.ok(reader);
  const check = () => reader.guide.observe(recipe, reader.binding);
  assert.deepEqual(await check(), { variant: "unmet", diagnosis: [{ code: "oauth_token_rejected" }] });
  for (failure of [{ code: 1, stderr: "Cannot read the keychain" }, { code: "ENOENT" }, { code: null }])
    assert.equal((await check()).variant, "unavailable");
});
