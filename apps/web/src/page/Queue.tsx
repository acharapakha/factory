import "./queue.css";
import { Button } from "@astryxdesign/core/Button";
import { type ReactNode, type RefObject, useLayoutEffect, useRef, useState } from "react";
import type { Board } from "../reads.ts";
import { useQueue } from "./queue-connection.ts";
import { type Blocker, failureText, type QueueCard, type QueueView, queueOf, trackerName } from "./queue-view.ts";
import { age } from "./view.ts";

/** The factory asks the tracker again after ten minutes. An answer that is older than this was not renewed. */
const OLD_MS = 12 * 60_000;
/** After these the factory lets another ticket start. It has at most one item of a project open at a time. */
const FREE = ["closed", "failed", "cancelled"];
const ENDED = ["delivered", ...FREE];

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

function Start({ ticket, projectId }: { readonly ticket: string; readonly projectId: string }) {
  const [said, say] = useState("");
  const line = `node apps/cli/src/main.ts --project ${projectId} start ${ticket}`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(line);
      say("Copied.");
    } catch {
      say("The browser doesn't allow it. Select the command and copy it.");
    }
  };
  return (
    <>
      <pre>{line}</pre>
      <div className="copy">
        <Button label={`Copy the command that starts ${ticket}`} onClick={copy}>
          Copy the command
        </Button>
        <span role="status">{said}</span>
      </div>
    </>
  );
}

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
  readonly startable: "yes" | "another_open" | "perhaps_started" | "unknown";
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
      {startable === "yes" && <Start ticket={key} projectId={projectId} />}
      {startable === "perhaps_started" && <p>It may already have been started.</p>}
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
          Waits for {tickets(blockers.length)}
          {done > 0 && `. ${done} more ${done === 1 ? "is" : "are"} done`}.
        </p>
        {circle.length > 0 && (
          <p>{`These tickets wait for each other: ${circle.join(", ")}. Somebody has to remove one link.`}</p>
        )}
      </div>
      <ul aria-label={`${key} waits for`}>
        {blockers.map((blocker) => (
          <BlockerLine key={blocker.key} blocker={blocker} />
        ))}
      </ul>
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
  readonly complete: boolean;
  readonly current: boolean;
  readonly board: Board;
  readonly tracker: string;
  readonly now: number;
}
function Lists({ view, complete, current, board, tracker, now }: ListProps) {
  const { ready, waiting, working } = view;
  const shown = new Set([...ready, ...waiting].map(({ key }) => key));
  // The open item is the one that was started last, so the board has read it.
  const open = board.items.filter(({ status }) => !FREE.includes(status.status)).map(({ ticket }) => ticket.key);
  const startable = !current ? "unknown" : open.length > 0 ? "another_open" : board.older ? "perhaps_started" : "yes";
  const more = complete ? "" : "+";
  const none = complete ? "" : " There can be more than were read.";
  if (shown.size + working.length === 0)
    return (
      <p className="quiet">
        {`No ticket ${current ? "is" : "was"} marked as to do in ${tracker}${current ? "" : " then"}.${none}`}
      </p>
    );
  return (
    <>
      {startable === "another_open" && (
        <p>
          {`${open.join(", ")} ${open.length === 1 ? "is" : "are"} at work. The next ticket can be started when ${open.length === 1 ? "it has" : "they have"} ended.`}
        </p>
      )}
      {!current && working.length > 0 && (
        <p className="quiet">{`Not in these lists, because the factory works on them: ${working.join(", ")}.`}</p>
      )}
      {startable === "unknown" && (
        <p className="problem">Whether one of these can be started now is unknown, so no command is shown.</p>
      )}
      {startable === "perhaps_started" && ready.length > 0 && (
        <p>
          {`The board knows only the ${board.items.length} tickets that were started last. A ready one may have been started before them, so no command is shown.`}
        </p>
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
                startable={startable}
                projectId={board.projectId}
              />
            ))}
          </ul>
        )}
      </Fold>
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
  /** Whether the board says how it is now. */
  readonly fresh: boolean;
  readonly now: number;
}
/** The tickets of the project's tracker. A person starts each of them, so nothing here says which one is started next. */
export function Queue({ board, fresh, now }: Props) {
  const [{ queue: last, failed, refreshing, refreshFrom }, refresh] = useQueue();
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
            ? `${unread} Which tickets are ready is unknown.`
            : queue
              ? "This project has no ticket tracker that the factory can read."
              : "Asking the factory for the tickets…"}
        </p>
      </section>
    );
  const { source, asking, answer, failure } = queue;
  const tracker = trackerName(source);
  const early = refreshFrom !== undefined && Date.parse(refreshFrom) > now;
  const old = answer !== undefined && now - Date.parse(answer.at) > OLD_MS;
  const current = fresh && !old && !failed && failure === undefined;
  const active = new Set(
    board.items.filter(({ status }) => !ENDED.includes(status.status)).map(({ ticket }) => ticket.key),
  );
  const view = answer && queueOf(answer.list, source, { active, current });
  const more = answer?.list.complete === false ? " or more" : "";
  return (
    <section className="queue" {...place}>
      <h2 ref={heading} tabIndex={-1}>
        Tickets to do in {tracker}
      </h2>
      {/* It stays on the page, so that a screen reader says each new number. */}
      <p role="status" className="spoken">
        {view && current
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
        <Button label={`Ask ${tracker} now`} onClick={refresh} isDisabled={refreshing || asking || early} />
        <span role="status">
          {refreshing || asking
            ? `${tracker} is being asked. That can take half a minute.`
            : early
              ? `${tracker} was asked less than a minute ago. You can ask again in a moment.`
              : ""}
        </span>
      </div>
      {answer && view && (
        <>
          {!answer.list.complete && (
            <p className="problem">
              {`The list is not complete. ${tracker} has more tickets than are shown here, or it changed while it was read.`}
            </p>
          )}
          <p>By priority, then the oldest first. The factory starts none of them by itself: you start each one.</p>
          <Lists
            view={view}
            complete={answer.list.complete}
            current={current}
            board={board}
            tracker={tracker}
            now={now}
          />
          <p className="quiet">
            {`Already in progress in ${tracker}: ${view.inProgress || "none"}. Not marked as to do (backlog and triage): ${
              answer.list.backlog.complete
                ? answer.list.backlog.count || "none"
                : `${answer.list.backlog.count} or more`
            }.`}
          </p>
        </>
      )}
    </section>
  );
}
