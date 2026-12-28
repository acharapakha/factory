// Everything that depends on how Markdown is read, decided by a parser. What the parser and Linear might read
// differently is not clearly safe, and is refused.

import { createHash } from "node:crypto";
import { Lexer, lexer, type Token, type Tokens, walkTokens } from "marked";

// biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what this finds
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;
/** The start of a tag, image, link or address in text where the parser found none. */
const UNCLEAR = /<[^\s=]|!\[|\]\(|\]\[|\/\//;
/** An address that every reader takes apart in the same way. */
const PLAIN_URL = /^https:\/\/[^/\\\s<>][^\\\s<>]*$/i;
/** A last line that is a marker, once its escapes are gone. */
const MARKER_LINE = /^(<!-- factory:key=\S+ -->|\[factory:key=\S+\])$/;

const isLink = (token: Token): token is Tokens.Link => token.type === "link";
const isList = (token: Token): token is Tokens.List => token.type === "list";
const isTable = (token: Token): token is Tokens.Table => token.type === "table";
const childrenOf = (token: Token): Token[] | undefined => ("tokens" in token ? token.tokens : undefined);
const textOf = (token: Token): string => ("text" in token && typeof token.text === "string" ? token.text : token.raw);

const linkAllowed = (url: string, hosts: readonly string[] | undefined): boolean =>
  PLAIN_URL.test(url) && URL.canParse(url) && (hosts === undefined || hosts.includes(new URL(url).hostname));

/** Whether the text has no HTML, image, control character or link outside the allowed hosts, and nothing unclear. */
export function isSafe(text: string, hosts: readonly string[] | undefined): boolean {
  let safe = text.search(CONTROL) < 0;
  walkTokens(lexer(text), (token) => {
    if (["html", "image", "def"].includes(token.type)) safe = false;
    else if (isLink(token)) safe &&= linkAllowed(token.href, hosts);
    else if (childrenOf(token) === undefined && !isList(token) && !isTable(token)) {
      // The text of an allowed bare link is the link itself.
      const rest = linkAllowed(token.raw, hosts) ? token.raw.slice("https://".length) : token.raw;
      safe &&= !UNCLEAR.test(rest);
    }
  });
  return safe;
}

/** The words alone, with allowed links written out. The result still has to pass `isSafe`. */
export function toPlain(text: string, hosts: readonly string[] | undefined): string {
  const words = (tokens: readonly Token[]): string =>
    tokens
      .map((token) => {
        if (token.type === "html" || token.type === "image") return "";
        if (isLink(token)) {
          const label = token.autolink === true ? "" : words(token.tokens);
          if (!linkAllowed(token.href, hosts)) return label;
          return label === "" ? token.href : `${label} (${token.href})`;
        }
        const children = childrenOf(token);
        return children === undefined ? textOf(token).replace(/[<[\]\\]/g, "") : words(children);
      })
      .join("");
  return words(Lexer.lexInline(text.replace(CONTROL, ""))).trim();
}

/** What a text says, without how it is spelled: escapes, list signs and empty lines do not count. Code does. */
function outline(tokens: readonly Token[]): readonly unknown[] {
  const out: unknown[] = [];
  const cell = (item: Tokens.TableCell) => [item.align, outline(item.tokens)];
  for (const token of tokens) {
    const children = childrenOf(token);
    if (token.type === "space") continue;
    if (isList(token)) {
      const items = token.items.map((item) => [item.task, item.checked, outline(item.tokens)]);
      out.push(["list", token.ordered, token.start, items]);
    } else if (isTable(token)) {
      out.push(["table", token.header.map(cell), token.rows.map((row) => row.map(cell))]);
    } else if (children !== undefined) {
      // A list item's text is a paragraph once an empty line follows it.
      const type = token.type === "text" ? "paragraph" : token.type;
      const more = [
        "depth" in token ? token.depth : null,
        "href" in token ? token.href : null,
        "title" in token ? token.title : null,
      ];
      out.push([type, more, outline(children)]);
    } else if (token.type === "text" || token.type === "escape") {
      const last = out.at(-1);
      if (typeof last === "string") out[out.length - 1] = last + textOf(token);
      else out.push(textOf(token));
    } else {
      const lang = "lang" in token ? token.lang : null;
      out.push([token.type, lang, token.type === "html" ? token.raw.trim() : textOf(token)]);
    }
  }
  return out;
}

/** The marker is no Markdown of the author, so it is compared by itself. */
function meaning(text: string): string {
  const lines = text.trim().split("\n");
  const last = (lines.at(-1) ?? "").replaceAll("\\", "");
  const marked = MARKER_LINE.test(last);
  return JSON.stringify([
    marked ? last : null,
    outline(lexer((marked ? lines.slice(0, -1) : lines).join("\n").trim())),
  ]);
}
export const sameText = (one: string, other: string): boolean => meaning(one) === meaning(other);

/** The same for two tickets that say the same. Another version of the parser may give another one. */
export const textDigest = (title: string, description: string): string =>
  createHash("sha256")
    .update(JSON.stringify([title.trim(), meaning(description)]))
    .digest("hex");

/** Looks in the raw text without escapes: a marker that is spelled oddly must still be found. */
export function hasMarker(text: string, key: string): boolean {
  const plain = text.replaceAll("\\", "");
  return plain.includes(`<!-- factory:key=${key} -->`) || plain.includes(`[factory:key=${key}]`);
}
