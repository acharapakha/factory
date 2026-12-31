import { expect, test } from "bun:test";
import { Readable } from "node:stream";
import { npmPath, npmResponse } from "../src/bindings/npm.ts";

const url = "https://packages.example.org/repository/npm/";
const token = "example-test-only-value";
const metadata = {
  name: "@team/example",
  "dist-tags": { latest: "1.0.0" },
  versions: {
    "1.0.0": {
      dist: { tarball: `${url}@team/example/-/example-1.0.0.tgz`, integrity: "sha512-example" },
    },
  },
};

test.each(["example-1.0.0.tgz", "@team/example-1.0.0.tgz"])(
  "npm rewrites and serves a scoped package archive named %s",
  async (archive) => {
    const request = npmPath("/@team%2fexample");
    expect(request).toEqual({ path: "@team%2fexample", tarball: false });
    if (!request) throw new Error("Missing package path");
    const path = `@team/example/-/${archive}`;
    const packument = JSON.stringify(metadata).replace("@team/example/-/example-1.0.0.tgz", path);
    const body = await npmResponse(Readable.from([packument]), request, url, token);
    expect(JSON.parse(String(body))).toEqual({
      ...metadata,
      versions: {
        "1.0.0": {
          dist: {
            tarball: `http://npm.proxy.invalid/${path}`,
            integrity: "sha512-example",
          },
        },
      },
    });
    expect(npmPath(`/${path}`)).toEqual({ path, tarball: true });
  },
);

test("npm accepts exact package and archive paths and refuses other requests", () => {
  expect(npmPath("/example/-/example-1.0.0.tgz")).toEqual({
    path: "example/-/example-1.0.0.tgz",
    tarball: true,
  });
  for (const path of [
    "//other.example.org/example",
    "/-/npm/v1/security/advisories/bulk",
    "/example?write=true",
    "/foo/../example",
    "/foo%2fexample",
    "/example/-/%2e%2e",
    "/example/-/archive.tgz/extra",
    "/@team/example/-/@team/../archive.tgz",
    "/@team/example/-/@team/archive.tgz?query=1",
  ]) {
    expect(npmPath(path)).toBeUndefined();
  }
});

test("npm refuses metadata with another download origin or a reflected credential", async () => {
  const request = { path: "example", tarball: false };
  for (const body of [
    JSON.stringify(metadata).replace(url, "https://other.example.org/"),
    JSON.stringify({ ...metadata, description: token }),
  ]) {
    await expect(npmResponse(Readable.from([body]), request, url, token)).rejects.toThrow("Invalid npm response");
  }
});

test("npm archive streaming refuses a credential split over two chunks", async () => {
  const request = { path: "example/-/example-1.0.0.tgz", tarball: true };
  const clean = Readable.from(["example ", "bytes"]);
  expect(await Readable.from(await npmResponse(clean, request, url, token)).toArray()).toEqual([
    Buffer.from("example bytes"),
  ]);
  const reflected = Readable.from([token.slice(0, 7), token.slice(7)]);
  const body = Readable.from(await npmResponse(reflected, request, url, token));
  await expect(body.toArray()).rejects.toThrow("Invalid npm response");
});
