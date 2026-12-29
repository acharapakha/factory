import { describe, expect, it } from "bun:test";
import { githubEntry, githubReadGuide } from "@acharapakha/factory-connectors/github";
import type { ProjectConfiguration } from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import { chooseCodeHost, codeHosts } from "../src/bindings/code-hosts.ts";

describe("code hosts", () => {
  it("the project's code-host connector picks the entry that reads the repository", () => {
    const repository = { codeHostInstanceId: "github:gh:github.com:octo", externalRepoId: "example:shop" };
    const place = { hostname: "github.com", account: "reader", repo: { owner: "second", name: "shop" } };
    const host = githubEntry.open(place);
    const guide = githubReadGuide(place);
    const second: (typeof codeHosts)[number] = {
      id: "connector-second",
      place: () => ({ repo: place.repo }),
      open: (bound) => {
        expect(bound.repo).toEqual(place.repo);
        return host;
      },
      readGuide: (bound) => {
        expect(bound.repo).toEqual(place.repo);
        return guide;
      },
    };
    const bind = (connector: string, connectorInstanceId = repository.codeHostInstanceId) =>
      ({
        port: "code-host",
        connector,
        connectorInstanceId,
        slot: "code",
        requiredCapabilities: [],
        enrollmentGeneration: 1,
        configDigest: digest(connector),
      }) satisfies ProjectConfiguration["connectors"][number];
    const choose = (connectors: ProjectConfiguration["connectors"], changed = repository) =>
      chooseCodeHost({ connectors }, changed, [...codeHosts, second]);
    const githubPlace = {
      hostname: "github.com",
      account: "octo",
      repo: { owner: "example", name: "shop" },
    };
    expect(choose([bind("connector-github")]).place).toEqual(githubPlace);
    const selected = choose([bind("connector-second")]);
    expect(selected.place).toEqual({ repo: place.repo });
    expect(selected.open()).toBe(host);
    expect(selected.readGuide()).toBe(guide);
    expect(() => choose([bind("connector-other")])).toThrow(
      "This worker has no code host for the connector connector-other",
    );
    expect(() => choose([bind("connector-github")], { ...repository, externalRepoId: "shop" })).toThrow(
      "The connector connector-github can't read the repository's IDs",
    );
    expect(() => choose([bind("connector-github", "another"), bind("connector-other")])).toThrow(
      "This worker has no code host for the connector connector-other",
    );
    expect(() => choose([bind("connector-github", "another")])).toThrow(
      "The project's configuration has no code host for its repository",
    );
  });
});
