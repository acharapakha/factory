// What the board and the page of an item both show.
import type { Critical } from "../reads.ts";
import type { Problem } from "./connection.ts";
import { age, type Card, looks, type State } from "./view.ts";

export const PROBLEMS: Readonly<Record<Problem, string>> = {
  offline: "The board doesn't answer. Check that the factory runs.",
  no_answer: "The factory doesn't answer. Check that it runs.",
  login_refused: "The factory no longer accepts the board's login. Start the factory again to give it a new one.",
};

function ItemCard({ card, word, now }: { readonly card: Card; readonly word: string; readonly now: number }) {
  return (
    <li className="card" data-state={card.state}>
      <StateWord state={card.state} />
      <Heading {...card} />
      {card.says && <p>{card.says}</p>}
      <Since word={word} at={card.at} now={now} />
      <PullRequest {...card} />
    </li>
  );
}

function clock(instant: string): string {
  const [at, today] = [new Date(instant), new Date()];
  const time = at.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  return at.toDateString() === today.toDateString()
    ? time
    : `${at.toLocaleDateString("en-GB", { day: "numeric", month: "short", ...(at.getFullYear() !== today.getFullYear() && { year: "numeric" }) })}, ${time}`;
}

export function Since({ word, at, now }: { readonly word: string; readonly at: string | undefined; readonly now: number }) {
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

export function Heading({ ticket, title }: { readonly ticket: string; readonly title?: string | undefined }) {
  return (
    <h3>
      <code>{ticket}</code> {title}
    </h3>
  );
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

export const PROGRAM = "node apps/cli/src/main.ts";
export const itemLink = (itemId: string) => `#/items/${itemId}`;
