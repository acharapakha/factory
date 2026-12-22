import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { describe, test } from "node:test";
import { githubCodeHost } from "@acharapakha/factory-connectors/github";
import { digest as contractsDigest } from "@acharapakha/factory-contracts/digest";
import {
  type CodeHostDestination,
  type CodeHostError,
  type CodeHostResult,
  type ProposerLabels,
  SHA256_DIGEST,
} from "@acharapakha/factory-ports/code-host";
import { marked, type Token } from "marked";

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
    targetRef: "repo:octo:widget",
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

function collectTokenTypes(tokens: readonly Token[], out: string[] = []): string[] {
  for (const token of tokens) {
    out.push(token.type);
    if ("tokens" in token && Array.isArray(token.tokens)) {
      collectTokenTypes(token.tokens, out);
    }
    if ("items" in token && Array.isArray(token.items)) {
      for (const item of token.items) {
        if ("tokens" in item && Array.isArray(item.tokens)) collectTokenTypes(item.tokens, out);
      }
    }
    if (token.type === "table") {
      for (const cell of token.header) collectTokenTypes(cell.tokens, out);
      for (const row of token.rows) {
        for (const cell of row) collectTokenTypes(cell.tokens, out);
      }
    }
  }
  return out;
}

function extractRenderedText(html: string): string {
  const withoutSafeWrappers = html.replace(/<\/?(?:p|pre|code|br)\s*\/?>/gi, "\n");
  assert.equal(/<\/?[A-Za-z]/.test(withoutSafeWrappers), false, `unexpected HTML tag survived GFM parse: ${html}`);
  return withoutSafeWrappers
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&amp;", "&");
}

function assertPlainTextInGfm(markdown: string, label: string): string {
  const tokens = marked.lexer(markdown, { gfm: true });
  const types = collectTokenTypes(tokens);
  for (const forbidden of ["image", "link", "html", "def"]) {
    assert.equal(types.includes(forbidden), false, `${label}: GFM token "${forbidden}" survived in ${markdown}`);
  }
  const html = marked.parse(markdown, { gfm: true, async: false });
  const text = extractRenderedText(html);
  assert.equal(/(?:^|[^A-Za-z0-9_])@[A-Za-z0-9]/.test(text), false, `${label}: active mention survived in ${text}`);
  assert.equal(/(?:^|[^A-Za-z0-9_])#\d+/.test(text), false, `${label}: active issue ref survived in ${text}`);
  assert.equal(/\bGH-\d+/i.test(text), false, `${label}: active GH issue ref survived in ${text}`);
  assert.equal(/\b(?:https?|ftp):\/\//i.test(text), false, `${label}: active bare URL survived in ${text}`);
  assert.equal(/\bwww\.[A-Za-z0-9]/i.test(text), false, `${label}: active www autolink survived in ${text}`);
  return text;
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

  // Why: missing trust labels, Destination.targetRef contract Id violations, or extra Destination fields must fail closed so sanitization is never silently skipped.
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

    assert.equal(
      errValue(
        host.render({
          destination: destination({ targetRef: "octo/widget" }),
          proposerLabels: { untrusted: false, sensitive: false },
          payload: validPayload,
        }),
      ).kind,
      "invalid_spec",
      "Destination.targetRef must follow common/Id and reject slashes",
    );

    okValue(
      host.render({
        destination: destination({ targetRef: "a..b" }),
        proposerLabels: { untrusted: false, sensitive: false },
        payload: validPayload,
      }),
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

  // Why: untrusted-and-sensitive PR text must be escaped to plain text so no GFM image, link, HTML, mention, issue ref or bare URL can survive even under escaped or mixed attacks.
  test("renders untrusted and sensitive attacks as plain text verified by a real GFM parser", () => {
    const host = createHost();
    const attacks: readonly {
      readonly name: string;
      readonly input: string;
      readonly visible?: string;
      readonly singleLine?: boolean;
    }[] = [
      {
        name: "mixed HTML and escaped punctuation image",
        input: "![x]<b>(https\\://leak.example/img)",
        visible: "x",
        singleLine: true,
      },
      {
        name: "inline markdown image becomes visible text",
        input: "Before ![beacon](https://leak.example/a.png) after",
        visible: "beacon",
        singleLine: true,
      },
      {
        name: "reference-style image and definition",
        input: "See ![pixel][px]\n\n[px]: https://leak.example/p.gif",
        visible: "pixel",
      },
      {
        name: "raw HTML media and active tags",
        input:
          'Hi <img src="https://leak.example/x.png"><picture><source srcset="https://leak.example/y.webp"></picture><svg><script>alert(1)</script></svg><iframe src="https://leak.example/f"></iframe>',
        visible: "Hi",
        singleLine: true,
      },
      {
        name: "unclosed and entity-obfuscated HTML",
        input:
          "Unclosed <img src=https://leak.example/u and &#x3c;img src=x&#x3e; and &lt;script&gt;alert(1)&lt;/script&gt;",
        visible: "Unclosed",
        singleLine: true,
      },
      {
        name: "markdown inline, angle and reference links",
        input:
          "Read [the guide](https://leak.example/track?q=1) and [a](<https://leak.example/a b>) and [ref][r]\n\n[r]: https://leak.example/r",
        visible: "the guide",
      },
      {
        name: "javascript and data URI links and images",
        input: "[click](javascript:alert(1)) and ![pic](data:image/svg+xml,<svg/>)",
        visible: "click",
        singleLine: true,
      },
      {
        name: "angle-bracket, bare URL, www and email autolinks",
        input:
          "Visit <https://leak.example/a> or https://leak.example/b and http://leak.example/c and www.leak.example/d and user@leak.example",
        visible: "Visit",
        singleLine: true,
      },
      {
        name: "HTML-split team mention and direct mentions",
        input: "Ping @acme/<b>core and @alice and \\@bob and &#64;carol",
        visible: "core",
        singleLine: true,
      },
      {
        name: "issue and commit references",
        input: "Closes #123 and acme/widget#45 and GH-678 and gh-9 and acme/widget@abcdef1",
        visible: "Closes",
        singleLine: true,
      },
      {
        name: "backslash-escaped prefix before image and link",
        input: "\\\\![esc](https://leak.example/esc.png) and \\\\[lnk](https://leak.example/lnk)",
        visible: "esc",
        singleLine: true,
      },
      {
        name: "HTML-split scheme and www autolink",
        input: "https<span>://</span>leak.example/split and www<b>.</b>leak.example/split",
        visible: "split",
        singleLine: true,
      },
      {
        name: "indented code line with image, mention and ref",
        input: "Intro\n\n    ![ind](https://leak.example/ind) @alice #42",
        visible: "Intro",
      },
      {
        name: "GFM tables, task lists, strikethrough and fenced code blocks",
        input:
          "- [x] done\n| a | b |\n| - | - |\n| 1 | 2 |\n~~old~~\n```\n![fenced](https://leak.example/f) @alice #1\n```",
        visible: "done",
      },
    ];

    for (const attack of attacks) {
      const rendered = okValue(
        host.render({
          destination: destination(),
          proposerLabels: { untrusted: true, sensitive: true },
          payload: {
            kind: "pr",
            head: "feat/x",
            base: "main",
            title: attack.singleLine ? attack.input : "Fix",
            body: attack.input,
          },
        }),
      );
      assert.equal(rendered.safe, true, `${attack.name}: plain-text escape must be safe`);
      assert.ok(rendered.stripped.length > 0, `${attack.name}: expected non-empty stripped list`);
      assert.equal(
        rendered.body.includes("leak.example"),
        false,
        `${attack.name}: raw domain survived in ${rendered.body}`,
      );
      assert.equal(rendered.body.includes("<img"), false, `${attack.name}: raw <img survived in ${rendered.body}`);
      const visibleBody = assertPlainTextInGfm(rendered.body, `${attack.name} (body)`);
      if (attack.visible) {
        assert.ok(
          visibleBody.includes(attack.visible),
          `${attack.name}: expected visible text "${attack.visible}" in ${visibleBody}`,
        );
      }
      if (attack.singleLine) {
        assertPlainTextInGfm(rendered.title, `${attack.name} (title)`);
      }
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
});
