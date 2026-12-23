// What the board and the page of an item both show.
import { type ReactNode, useSyncExternalStore } from "react";
import type { Critical } from "../reads.ts";
import type { Problem } from "./connection.ts";
import { age, type Card, looks, type State } from "./view.ts";

export const PROBLEMS: Readonly<Record<Problem, string>> = {
  offline: "The board doesn't answer. Check that the factory runs.",
  no_answer: "The factory doesn't answer. Check that it runs.",
  login_refused: "The factory no longer accepts the board's login. Start the factory again to give it a new one.",
};

export function clock(instant: string): string {
  const [at, today] = [new Date(instant), new Date()];
  const time = at.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  return at.toDateString() === today.toDateString()
    ? time
    : `${at.toLocaleDateString("en-GB", { day: "numeric", month: "short", ...(at.getFullYear() !== today.getFullYear() && { year: "numeric" }) })}, ${time}`;
}

export function Since({
  word,
  at,
  now,
}: {
  readonly word: string;
  readonly at: string | undefined;
  readonly now: number;
}) {
  if (at === undefined) return <p className="since">{word}: unknown when</p>;
  return (
    <p className="since">
      {word} <time dateTime={at}>{clock(at)}</time>, {age(at, now)}
    </p>
  );
}

export function StateWord({ state, count }: { readonly state: State; readonly count?: number }) {
  const { word, mark } = looks[state];
  return (
    <span className="stateWord" data-state={state}>
      <span aria-hidden="true">{mark}</span> {count === undefined ? word : `${count} ${word.toLowerCase()}`}
    </span>
  );
}

interface Name {
  readonly itemId?: string | undefined;
  readonly ticket: string;
  readonly title?: string | undefined;
}
/** The name of an item, as the link to its page when there is one. */
export function Heading({ itemId, ticket, title }: Name) {
  const name = (
    <>
      <code>{ticket}</code> {title}
    </>
  );
  return <h3>{itemId === undefined ? name : <a href={itemLink(itemId)}>{name}</a>}</h3>;
}

export function PullRequest({ pullRequest }: Pick<Card, "pullRequest">) {
  if (!pullRequest) return null;
  const text = `Pull request ${pullRequest.label}`;
  return pullRequest.url === undefined ? (
    <p>{text}</p>
  ) : (
    <a href={pullRequest.url} target="_blank" rel="noreferrer">
      {text}
    </a>
  );
}

export function CriticalWord({ critical }: { readonly critical: Critical }) {
  switch (critical.state) {
    case "critical":
      return (
        <div className="critical">
          <strong>Critical change</strong>
          <ul>
            {[...new Set(critical.hits.map(({ reason }) => reason))].map((reason) => (
              <li key={reason}>{reason}</li>
            ))}
          </ul>
        </div>
      );
    case "not_critical":
      return <p>Not a critical change</p>;
    case "unknown":
      return (
        <p className="critical">
          <strong>Unknown whether the change is critical</strong>
        </p>
      );
  }
}

export const Warning = ({ children }: { readonly children: ReactNode }) => <p className="warn">{children}</p>;
/** A command to copy. Where there can be none, the page says so and shows nothing of what stood there. */
export const Line = ({ command }: { readonly command: string | undefined }) =>
  command === undefined ? (
    <Warning>No command can stand here: an ID in it doesn't have the form of an ID.</Warning>
  ) : (
    <pre>{command}</pre>
  );

const ITEM = "#/items/";
const itemLink = (itemId: string) => `${ITEM}${itemId}`;
/** The item that the page's address names. */
const itemIn = (hash: string) => (hash.startsWith(ITEM) ? hash.slice(ITEM.length) : undefined);
/** Puts the focus on the link to an item, also when the part of the board that holds it is folded. */
export function focusLinkTo(itemId: string) {
  const link = document.querySelector<HTMLElement>(`a[href="${itemLink(CSS.escape(itemId))}"]`);
  const folded = link?.closest("details");
  if (folded) folded.open = true;
  link?.focus();
}

const onHash = (changed: () => void) => {
  addEventListener("hashchange", changed);
  return () => removeEventListener("hashchange", changed);
};
export const useItemId = () => useSyncExternalStore(onHash, () => itemIn(location.hash));
