import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { describe, test } from "node:test";
import { githubCodeHost } from "@acharapakha/factory-connector-github";
import { digest as contractsDigest } from "@acharapakha/factory-contracts/digest";
import {
  type CodeHostDestination,
  type CodeHostError,
  type CodeHostResult,
  type ProposerLabels,
  SHA256_DIGEST,
} from "@acharapakha/factory-ports/code-host";

const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const pem = privateKey.export({ format: "pem", type: "pkcs8" }).toString();

function createHost() {
  return githubCodeHost({
    appId: "12",
    installationId: "34",
    auth: { getPrivateKey: async () => ({ reveal: () => Buffer.from(pem), revealText: () => pem }) },
    transport: async () => {
      throw new Error("render must not perform network I/O");
    },
  });
}

function destination(overrides: Partial<CodeHostDestination> = {}): CodeHostDestination {
  return {
    effectClass: "open_pr",
    connectorInstanceId: "code-host-main",
    targetRef: "octo/widget",
    audience: "aud-project-1",
    reach: "project_inert",
    shipping: false,
    triggersExecutor: "no",
    factsRevision: "facts-1",
    checkedAt: "2026-12-22T12:00:00.000Z",
    ...overrides,
  };
}

function okValue<T>(result: CodeHostResult<T>): T {
  if (!result.ok) assert.fail(`expected success, got ${JSON.stringify(result.error)}`);
  return result.value;
}

function errValue<T>(result: CodeHostResult<T>): CodeHostError {
  if (result.ok) assert.fail("expected failure, got success");
  return result.error;
}

describe("connector-github render", () => {
  // Why: approvals bind to the rendered representation digest, which must normalize line endings/trailing spaces and match contracts/digest over { head, base, title, body }.
  test("normalizes line endings and trailing whitespace deterministically and matches contracts/digest", () => {
    const host = createHost();
    const clean: ProposerLabels = { untrusted: false, sensitive: false };

    const first = okValue(
      host.render({
        destination: destination(),
        proposerLabels: clean,
        payload: {
          kind: "pr",
          head: "feat/render",
          base: "main",
          title: "Add render   ",
          body: "Line one   \r\nLine two\t \r\n\r\nLine three",
        },
      }),
    );
    const second = okValue(
      host.render({
        destination: destination(),
        proposerLabels: clean,
        payload: {
          kind: "pr",
          head: "feat/render",
          base: "main",
          title: "Add render",
          body: "Line one\nLine two\n\nLine three",
        },
      }),
    );

    assert.match(first.digest, SHA256_DIGEST);
    assert.equal(first.digest, second.digest);
    assert.equal(first.title, "Add render");
    assert.equal(first.body, "Line one\nLine two\n\nLine three");
    assert.equal(first.safe, true);
    assert.deepEqual(first.stripped, []);
    assert.equal(
      first.digest,
      contractsDigest({
        head: "feat/render",
        base: "main",
        title: "Add render",
        body: "Line one\nLine two\n\nLine three",
      }),
    );

    const changedBase = okValue(
      host.render({
        destination: destination(),
        proposerLabels: clean,
        payload: { kind: "pr", head: "feat/render", base: "release", title: "Add render", body: first.body },
      }),
    );
    assert.notEqual(changedBase.digest, first.digest);
  });

  // Why: missing trust labels or extra fields on Destination must fail closed so sanitization is never silently skipped.
  test("rejects missing or malformed proposerLabels, strict Destination violations, and invalid PR payloads", () => {
    const host = createHost();
    const validPayload = { kind: "pr" as const, head: "feat/a", base: "main", title: "Title", body: "Body" };

    const missingSensitive: Record<string, unknown> = { untrusted: true };
    assert.equal(
      errValue(
        host.render({
          destination: destination(),
          proposerLabels: missingSensitive as unknown as ProposerLabels,
          payload: validPayload,
        }),
      ).kind,
      "invalid_spec",
    );

    const missingUntrusted: Record<string, unknown> = { sensitive: true };
    assert.equal(
      errValue(
        host.render({
          destination: destination(),
          proposerLabels: missingUntrusted as unknown as ProposerLabels,
          payload: validPayload,
        }),
      ).kind,
      "invalid_spec",
    );

    const extraDest = Object.assign({ ...destination() }, { proposerTaintedSensitive: true });
    assert.equal(
      errValue(
        host.render({
          destination: extraDest,
          proposerLabels: { untrusted: false, sensitive: false },
          payload: validPayload,
        }),
      ).kind,
      "invalid_spec",
    );

    const badInstant = destination({ checkedAt: "not-an-instant" });
    assert.equal(
      errValue(
        host.render({
          destination: badInstant,
          proposerLabels: { untrusted: false, sensitive: false },
          payload: validPayload,
        }),
      ).kind,
      "invalid_spec",
    );

    for (const badPayload of [
      { ...validPayload, head: "refs/heads/feat" },
      { ...validPayload, base: "main..bad" },
      { ...validPayload, title: "   " },
      { ...validPayload, title: "line1\nline2" },
    ]) {
      assert.equal(
        errValue(
          host.render({
            destination: destination(),
            proposerLabels: { untrusted: false, sensitive: false },
            payload: badPayload,
          }),
        ).kind,
        "invalid_spec",
      );
    }
  });

  // Why: caller-supplied factory step markers could spoof control-plane annotations and must always be rejected regardless of trust labels.
  test("refuses caller-supplied factory step markers in body or title", () => {
    const host = createHost();
    for (const labels of [
      { untrusted: false, sensitive: false },
      { untrusted: true, sensitive: false },
      { untrusted: true, sensitive: true },
    ]) {
      const inBody = errValue(
        host.render({
          destination: destination(),
          proposerLabels: labels,
          payload: {
            kind: "pr",
            head: "feat/x",
            base: "main",
            title: "Summary",
            body: "Text\n<!-- factory:step=abc -->",
          },
        }),
      );
      assert.equal(inBody.kind, "policy_violation");
      if (inBody.kind === "policy_violation") assert.equal(inBody.rule, "spoofed_step_marker");

      const inTitle = errValue(
        host.render({
          destination: destination(),
          proposerLabels: labels,
          payload: {
            kind: "pr",
            head: "feat/x",
            base: "main",
            title: "Title <!-- FACTORY:step=1 -->",
            body: "Text",
          },
        }),
      );
      assert.equal(inTitle.kind, "policy_violation");
    }
  });

  // Why: untrusted-and-sensitive PR text must strip remote images, reference images, raw HTML, external links and autolinks so GitHub rendering cannot trigger remote fetches.
  test("strips remote images, reference images, raw HTML, external links and autolinks when untrusted and sensitive", () => {
    const host = createHost();
    const cases: readonly {
      readonly name: string;
      readonly body: string;
      readonly expectedStripped: string;
      readonly forbidden: readonly string[];
      readonly preserved?: string;
    }[] = [
      {
        name: "inline markdown image",
        body: "Before ![beacon](https://leak.example/a.png) after",
        expectedStripped: "markdown_image",
        forbidden: ["leak.example", "!["],
        preserved: "Before",
      },
      {
        name: "reference-style image and definition",
        body: "See ![pixel][px]\n\n[px]: https://leak.example/p.gif",
        expectedStripped: "reference_image",
        forbidden: ["leak.example", "[px]:"],
      },
      {
        name: "raw HTML media and active tags",
        body: 'Hi <img src="https://leak.example/x.png"><picture><source srcset="https://leak.example/y.webp"></picture><svg><script>alert(1)</script></svg><iframe src="https://leak.example/f"></iframe>',
        expectedStripped: "raw_html",
        forbidden: ["leak.example", "<img", "<picture", "<svg", "<script", "<iframe"],
      },
      {
        name: "markdown external link preserves text without URL",
        body: "Read [the guide](https://leak.example/track?q=1) now.",
        expectedStripped: "external_link",
        forbidden: ["leak.example", "https://"],
        preserved: "the guide",
      },
      {
        name: "angle-bracket and bare URL autolinks",
        body: "Visit <https://leak.example/a> or https://leak.example/b and www.leak.example/c",
        expectedStripped: "autolink",
        forbidden: ["leak.example"],
      },
    ];

    for (const c of cases) {
      const rendered = okValue(
        host.render({
          destination: destination(),
          proposerLabels: { untrusted: true, sensitive: true },
          payload: { kind: "pr", head: "feat/x", base: "main", title: "Fix", body: c.body },
        }),
      );
      assert.equal(rendered.safe, true, `${c.name}: expected clean strip with safe=true`);
      assert.ok(rendered.stripped.includes(c.expectedStripped as never), `${c.name}: missing ${c.expectedStripped}`);
      for (const forbidden of c.forbidden) {
        assert.equal(rendered.body.includes(forbidden), false, `${c.name}: ${forbidden} survived in ${rendered.body}`);
      }
      if (c.preserved) assert.ok(rendered.body.includes(c.preserved), `${c.name}: lost ${c.preserved}`);
      assert.equal(
        rendered.digest,
        contractsDigest({ head: "feat/x", base: "main", title: rendered.title, body: rendered.body }),
      );
    }
  });

  // Why: trusted or non-sensitive PR text should not be needlessly mangled when the proposer is not both untrusted and sensitive.
  test("preserves links and images when proposer is not both untrusted and sensitive", () => {
    const host = createHost();
    const body = "See [docs](https://example.org/docs) and ![logo](https://example.org/logo.png)";
    for (const labels of [
      { untrusted: false, sensitive: false },
      { untrusted: true, sensitive: false },
      { untrusted: false, sensitive: true },
    ]) {
      const rendered = okValue(
        host.render({
          destination: destination(),
          proposerLabels: labels,
          payload: { kind: "pr", head: "feat/x", base: "main", title: "Docs", body },
        }),
      );
      assert.equal(rendered.body, body);
      assert.equal(rendered.safe, true);
      assert.deepEqual(rendered.stripped, []);
    }
  });

  // Why: obfuscated or unparseable raw HTML/entities in untrusted-and-sensitive text must fail closed by escaping to plain text with safe=false so the broker forces human review.
  test("escapes obfuscated or malformed HTML/entities to plain text with safe=false for untrusted and sensitive input", () => {
    const host = createHost();
    for (const obfuscated of [
      "Unclosed <img src=https://leak.example/unclosed",
      "Entity obfuscated &#x3c;img src=x&#x3e;",
      "Named entity &lt;script&gt;alert(1)&lt;/script&gt;",
    ]) {
      const rendered = okValue(
        host.render({
          destination: destination(),
          proposerLabels: { untrusted: true, sensitive: true },
          payload: { kind: "pr", head: "feat/x", base: "main", title: "Fix", body: obfuscated },
        }),
      );
      assert.equal(rendered.safe, false, `expected safe=false for: ${obfuscated}`);
      assert.equal(rendered.body.includes("<img"), false);
      assert.equal(rendered.body.includes("leak.example"), false);
    }
  });
});
