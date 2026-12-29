import { describe, expect, it } from "bun:test";
import { githubReadGuide } from "@acharapakha/factory-connectors/github";

const repo = { owner: "example", name: "shop" };
const place = { hostname: "github.com", account: "reader", repo };
const recipe = { variant: "connector_setup", bindingRef: "github_read" } as const;

describe("guide", () => {
  it("the login guide puts only validated repository names in the command", () => {
    for (const change of [
      { hostname: "other.example" },
      { account: "who\n" },
      { repo: { ...repo, owner: "org/path" } },
      { repo: { ...repo, name: "shop;exit" } },
    ])
      expect(githubReadGuide({ ...place, ...change })).toBe(undefined);
    const reader = githubReadGuide(place);
    if (!reader) expect.unreachable();
    expect(
      reader.guide
        .describe(recipe, reader.binding)
        .actions.map((action) => action.variant === "command" && action.text),
    ).toStrictEqual([
      "gh auth login --hostname github.com --web",
      "gh api --hostname github.com user --jq .login",
      "gh api --hostname github.com repos/example/shop --jq '.full_name, .permissions.pull'",
    ]);
  });

  it("each check reopens the login and distinguishes denied access from an unreadable answer", async () => {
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
    if (!reader) expect.unreachable();
    const check = () => reader.guide.observe(recipe, reader.binding);
    if ((await check()).variant !== "met") expect.unreachable();
    login = "other";
    expect(await check()).toStrictEqual({ variant: "unmet", diagnosis: [{ code: "oauth_token_rejected" }] });
    login = place.account;
    reply = () => Response.json({ full_name: "example/shop", permissions: { pull: false } });
    expect(await check()).toStrictEqual({
      variant: "unmet",
      diagnosis: [{ code: "missing_permission", target: "contents:read" }],
    });
    reply = () => Response.json({ full_name: "else/shop", permissions: { pull: true } });
    if ((await check()).variant !== "unavailable") expect.unreachable();
    for (const [status, code] of [
      [404, "repository_not_accessible"],
      [403, "missing_permission"],
    ] as const) {
      reply = () => Response.json({ message: "private_value" }, { status });
      const result = await check();
      if (!(result.variant === "unmet")) expect.unreachable();
      if (result.diagnosis[0]?.code !== code) expect.unreachable();
      expect(JSON.stringify(result)).not.toMatch(/private_value/);
    }
    if (loads !== 6) expect.unreachable();
  });

  it("a missing login needs the owner while a local CLI failure leaves access unknown", async () => {
    let failure: object = { code: 1, stderr: "no oauth token found for github.com account reader\n" };
    const reader = githubReadGuide(place, {
      exec: async () => {
        throw failure;
      },
      transport: async () => expect.unreachable("No token was available"),
    });
    if (!reader) expect.unreachable();
    const check = () => reader.guide.observe(recipe, reader.binding);
    expect(await check()).toStrictEqual({ variant: "unmet", diagnosis: [{ code: "oauth_token_rejected" }] });
    for (failure of [{ code: 1, stderr: "Cannot read the keychain" }, { code: "ENOENT" }, { code: null }])
      if ((await check()).variant !== "unavailable") expect.unreachable();
  });
});
