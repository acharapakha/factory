import { describe, expect, it } from "bun:test";
import { checkToken, checkUrls, programEnvironment } from "@acharapakha/factory-platform/host-program";

describe("settings", () => {
  // Credentials and executable overrides must never be inherited from the launching shell.
  it("the child environment contains only the approved login fields and fixed paths", () => {
    const env = programEnvironment(
      { HOME: "/home", PATH: "untrusted", NODE_OPTIONS: "untrusted", API_KEY: "secret" },
      "/tmp",
    );
    expect(env).toEqual({ PATH: "/usr/bin:/bin", LANG: "en_US.UTF-8", HOME: "/home", TMPDIR: "/tmp" });
  });

  // A model process expands dollar expressions and may send its bearer token to a substituted host.
  it("tokens and tool endpoints cannot redirect a session", () => {
    const sandbox = "http://127.0.0.1:2";
    checkUrls({ sandbox, factory: "http://[::1]:3" });
    for (const factory of ["https://example.com", "http://user@127.0.0.1", "http://127.0.0.1/$TOKEN"])
      expect(() => checkUrls({ factory, sandbox })).toThrow();
    expect(() => checkToken(`${"a".repeat(43)}$`)).toThrow();
    expect(() => checkToken("a".repeat(42))).toThrow();
  });
});
