import "./queue.css";
import { failureText } from "@acharapakha/factory-contracts/words";
import { Button } from "@astryxdesign/core/Button";
import { type ReactNode, type RefObject, useLayoutEffect, useRef } from "react";
import type { Board } from "../reads.ts";
import { commandFor } from "./commands.ts";
import type { QueueState } from "./controller.ts";
import { Command } from "./parts.tsx";
import {
  type Blocker,
  evaluateQueue,
  inProgressText,
  isAnswerOld,
  openWork,
  type QueueCard,
  type QueueView,
  trackerName,
} from "./queue-view.ts";
import { age } from "./view.ts";

const LOOKS = {
  ready: { word: "Ready", mark: "○" },
  was_ready: { word: "Was ready", mark: "○" },
  waiting: { word: "Waiting", mark: "◷" },
  look: { word: "Somebody should look", mark: "▲" },
  working: { word: "In progress", mark: "●" },
} as const;

const tickets = (count: number) => `${count} ${count === 1 ? "ticket" : "tickets"}`;
const cardId = (key: string) => `ticket-${key}`;

function Moment({ at, now }: { readonly at: string; readonly now: number }) {
  const time = new Date(at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  return (
    <>
      <time dateTime={at}>{time}</time>, {age(at, now)}
    </>
  );
}

/** The key of a ticket, as the way to its card when it has one here. */
const Key = ({ of, shown }: { readonly of: string; readonly shown: boolean }) =>
  shown ? (
    <a href={`#${cardId(of)}`}>
      <code>{of}</code>
    </a>
  ) : (
    <code>{of}</code>
  );

interface TicketProps {
  readonly card: QueueCard;
  readonly tracker: string;
  readonly now: number;
}
function About({ card, tracker, now }: TicketProps) {
  const { key, title, priority, createdAt, url, state } = card;
  const { word, mark } = LOOKS[state];
  return (
    <>
      <span className="stateWord">
        <span aria-hidden="true">{mark}</span> {word}
      </span>
      <h4>
        <code>{key}</code> <bdi>{title}</bdi>
      </h4>
      <div className="facts">
        <p className="since">
          {priority === "none" ? "No priority" : `Priority: ${priority}`}. Created {age(createdAt, now)}.
        </p>
        {url !== undefined && (
          <a href={url} target="_blank" rel="noreferrer">
            {`Open ${key} in ${tracker}`}
          </a>
        )}
      </div>
    </>
  );
}

interface ReadyProps extends TicketProps {
  /** Whether the factory is known to accept its start at this moment. Only then the command is there. */
  readonly startable: boolean;
  readonly projectId: string;
  readonly shown: ReadonlySet<string>;
}
function ReadyCard({ card, startable, projectId, shown, ...rest }: ReadyProps) {
  const { key, state, holdsUp } = card;
  return (
    <li className="card" data-state={state} id={cardId(key)} tabIndex={-1}>
      <About card={card} {...rest} />
      {holdsUp.length > 0 && (
        <p className="keys">
          Waiting for it:{" "}
          {holdsUp.map((each) => (
            <Key key={each} of={each} shown={shown.has(each)} />
          ))}
        </p>
      )}
      {startable && (
        <Command
          command={commandFor(projectId, "start", key)}
          label={`Copy the command that starts ${key}`}
          text="Copy the command"
        />
      )}
    </li>
  );
}

function BlockerLine({ blocker }: { readonly blocker: Blocker }) {
  const { key, title, shown, state, says } = blocker;
  return (
    <li className="blocker" data-state={state}>
      <span className="tip" aria-hidden="true">
        ▸
      </span>
      <p>
        <Key of={key} shown={shown} /> <bdi>{title}</bdi>
      </p>
      <p className="stateWord">
        <span aria-hidden="true">{LOOKS[state].mark}</span> {says}
      </p>
    </li>
  );
}

/** A ticket and what it waits for, joined by lines. The list says the same to whoever can't see them. */
function WaitingCard({ card, ...rest }: TicketProps) {
  const { key, state, blockers, circle, done } = card;
  return (
    <li className="waits">
      <div className="card" data-state={state} id={cardId(key)} tabIndex={-1}>
        <About card={card} {...rest} />
        <p>
          {blockers.length === 0
            ? "Its readiness is unknown. Somebody should look."
            : `Waits for ${tickets(blockers.length)}${done > 0 ? `. ${done} more ${done === 1 ? "is" : "are"} done` : ""}.`}
        </p>
        {circle.length > 0 && (
          <p>{`These tickets wait for each other: ${circle.join(", ")}. Somebody has to remove one link.`}</p>
        )}
      </div>
      {blockers.length > 0 && (
        <ul aria-label={`${key} waits for`}>
          {blockers.map((blocker) => (
            <BlockerLine key={blocker.key} blocker={blocker} />
          ))}
        </ul>
      )}
    </li>
  );
}

/** Open at first. A long list can be put away. */
const Fold = ({ title, count, children }: { title: string; count: string; children: ReactNode }) => (
  <details open>
    <summary>
      <h3>
        {title} <span className="count">{count}</span>
      </h3>
    </summary>
    {children}
  </details>
);

interface ListProps {
  readonly view: QueueView;
  readonly board: Board;
  readonly tracker: string;
  readonly now: number;
}
function Lists({ view, board, tracker, now }: ListProps) {
  const { ready, waiting, startedIssues, complete, current, countSuffix: more } = view;
  const shown = new Set([...ready, ...waiting, ...startedIssues].map(({ key }) => key));
  const open = openWork(board, now);
  const none = complete ? "" : " There can be more than were read.";
  if (view.empty)
    return (
      <p className="quiet">
        {`No ticket ${current ? "is" : "was"} left to do in ${tracker}${current ? "" : " then"}.`}
      </p>
    );
  if (shown.size === 0) return null;
  return (
    <>
      {!current ? (
        <p className="problem">Whether one of these can be started now is unknown, so no command is shown.</p>
      ) : (
        open !== undefined && <p>{open}</p>
      )}
      {startedIssues.length > 0 && (
        <Fold title="Started tickets that need attention" count={`${startedIssues.length}${more}`}>
          <ul className="waitList">
            {startedIssues.map((card) => (
              <WaitingCard key={card.key} card={card} tracker={tracker} now={now} />
            ))}
          </ul>
        </Fold>
      )}
      <Fold title={current ? "Ready to pick up" : "Were ready then"} count={`${ready.length}${more}`}>
        {ready.length === 0 ? (
          <p className="quiet">{`${current ? "No ticket is ready." : "No ticket was ready then."}${none}`}</p>
        ) : (
          <ul className="cards">
            {ready.map((card) => (
              <ReadyCard
                key={card.key}
                card={card}
                tracker={tracker}
                now={now}
                shown={shown}
                startable={current && open === undefined}
                projectId={board.projectId}
              />
            ))}
          </ul>
        )}
      </Fold>
      {(waiting.length > 0 || !startedIssues.length) && (
        <Fold
          title={current ? "Waiting for other tickets" : "Waited for other tickets then"}
          count={`${waiting.length}${more}`}
        >
          {waiting.length === 0 ? (
            <p className="quiet">{`${current ? "No ticket waits for another one." : "No ticket waited for another one then."}${none}`}</p>
          ) : (
            <ul className="waitList">
              {waiting.map((card) => (
                <WaitingCard key={card.key} card={card} tracker={tracker} now={now} />
              ))}
            </ul>
          )}
        </Fold>
      )}
    </>
  );
}

/**
 * A new answer can move or remove the card that somebody is on. The browser then forgets the place, so this goes to
 * the same ticket's card, or to the heading when it has none any more.
 */
function useKeptPlace(heading: RefObject<HTMLElement | null>) {
  const place = useRef<string>(undefined);
  useLayoutEffect(() => {
    if (place.current === undefined || document.activeElement !== document.body) return;
    document.getElementById(place.current)?.focus();
    if (document.activeElement === document.body) heading.current?.focus();
  });
  return {
    onFocus: ({ target }: { readonly target: Element }) => {
      place.current = target.closest(".card")?.id;
    },
    // An element that is taken off the page is not left by anyone.
    onBlur: ({ target }: { readonly target: Element }) =>
      queueMicrotask(() => {
        if (target.isConnected && document.activeElement === document.body) place.current = undefined;
      }),
  };
}

interface Props {
  readonly board: Board;
  readonly queue: QueueState;
  readonly onRefresh: () => void;
  /** Whether the board says how it is now. */
  readonly fresh: boolean;
  readonly now: number;
}
/** The tickets of the project's tracker. A person starts each of them, so nothing here says which one is started next. */
export function Queue({
  board,
  queue: { queue: last, readAt, failed, refreshing, refreshFrom },
  onRefresh,
  fresh,
  now,
}: Props) {
  const heading = useRef<HTMLHeadingElement>(null);
  const place = useKeptPlace(heading);
  // The board's server can be started anew for another project while this page is open.
  const queue = last?.projectId === board.projectId ? last : undefined;
  const unread = "The board can't read the queue at the moment.";
  if (queue?.source === undefined)
    return (
      <section>
        <h2>Tickets to do</h2>
        <p className={failed ? "problem" : "quiet"}>
          {failed
            ? `${unread} Which tickets are ready is unknown. In progress: unknown.`
            : queue
              ? "This project has no ticket tracker that the factory can read."
              : "Asking the factory for the tickets…"}
        </p>
      </section>
    );
  const { source, asking, answer, failure } = queue;
  const tracker = trackerName(source);
  const early = refreshFrom !== undefined && Date.parse(refreshFrom) > now;
  const old = isAnswerOld(answer?.at, now);
  const view = evaluateQueue(queue, { boardFresh: fresh, readAt, failed, now });
  const progress = inProgressText(view);
  const more = view?.complete === false ? " or more" : "";
  return (
    <section className="queue" {...place}>
      <h2 ref={heading} tabIndex={-1}>
        Tickets to do in {tracker}
      </h2>
      {/* It stays on the page, so that a screen reader says each new number. */}
      <p role="status" className="spoken">
        {view?.current
          ? `${tickets(view.ready.length)}${more} ready to pick up, ${view.waiting.length}${more} waiting`
          : "It is unknown which tickets are ready"}
      </p>
      {answer && (
        <p className={old ? "problem" : "quiet"}>
          {old ? "Old: this is how it was at" : "As of"} <Moment at={answer.at} now={now} />. While this page is in
          sight, {tracker} is asked every ten minutes.
        </p>
      )}
      {failure && (
        <p className="problem">
          {`${tracker} gave no answer at the last question, ${age(failure.at, now)}. ${failureText(failure.reason)} ${
            answer ? "The tickets below are from before that." : "Which tickets are ready is unknown."
          }`}
        </p>
      )}
      {failed && <p className="problem">{`${unread} This is its last answer.`}</p>}
      <div className="copy">
        <Button label={`Ask ${tracker} now`} onClick={onRefresh} isDisabled={refreshing || asking || early} />
        <span role="status">
          {refreshing || asking
            ? `${tracker} is being asked. That can take half a minute.`
            : early
              ? `${tracker} was asked less than a minute ago. You can ask again in a moment.`
              : ""}
        </span>
      </div>
      {!answer && <p className="quiet">In progress: {progress}.</p>}
      {answer && view && (
        <>
          {!view.complete && (
            <p className="problem">
              {`The list is not complete. ${tracker} has more tickets than are shown here, or it changed while it was read.`}
            </p>
          )}
          <p>By priority, then the oldest first. The factory starts none of them by itself: you start each one.</p>
          <Lists view={view} board={board} tracker={tracker} now={now} />
          <p className="quiet">
            {`Already in progress, in ${tracker} or in this factory: ${progress}. Not marked as to do (backlog and triage): ${view.backlogText}.`}
          </p>
        </>
      )}
    </section>
  );
}
