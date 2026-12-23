import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { type ReactNode, useEffect } from "react";
import type { Board, Critical } from "../reads.ts";
import { type Problem, useBoard, useNow } from "./connection.ts";
import { Queue } from "./Queue.tsx";
import { SignIn } from "./SignIn.tsx";
import { type ApprovalCard, age, type Card, looks, type State, viewOf } from "./view.ts";

/** An answer older than this no longer says how it is now. */
const FRESH_MS = 60_000;
const TICK_MS = 5_000;
const OLDER = "An older one can still be open.";

const PROBLEMS: Readonly<Record<Problem, string>> = {
  offline: "The board doesn't answer. Check that the factory runs.",
  no_answer: "The factory doesn't answer. Check that it runs.",
  login_refused: "The factory no longer accepts the board's login. Start the factory again to give it a new one.",
};

function clock(instant: string): string {
  const [at, today] = [new Date(instant), new Date()];
  const time = at.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  return at.toDateString() === today.toDateString()
    ? time
    : `${at.toLocaleDateString("en-GB", { day: "numeric", month: "short", ...(at.getFullYear() !== today.getFullYear() && { year: "numeric" }) })}, ${time}`;
}

function Since({ word, at, now }: { readonly word: string; readonly at: string | undefined; readonly now: number }) {
  if (at === undefined) return <p className="since">{word}: unknown when</p>;
  return (
    <p className="since">
      {word} <time dateTime={at}>{clock(at)}</time>, {age(at, now)}
    </p>
  );
}

function StateWord({ state, count }: { readonly state: State; readonly count?: number }) {
  const { word, mark } = looks[state];
  return (
    <span className="stateWord" data-state={state}>
      <span aria-hidden="true">{mark}</span> {count === undefined ? word : `${count} ${word.toLowerCase()}`}
    </span>
  );
}

function Heading({ ticket, title }: { readonly ticket: string; readonly title?: string | undefined }) {
  return (
    <h3>
      <code>{ticket}</code> {title}
    </h3>
  );
}

function PullRequest({ pullRequest }: Pick<Card, "pullRequest">) {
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

function CriticalWord({ critical }: { readonly critical: Critical }) {
  switch (critical.state) {
    case "critical":
      return (
        <div className="critical">
          <strong>Critical change</strong>
          <ul>
            {critical.reasons.map((reason) => (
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

function Approval({ approval, projectId, now }: { approval: ApprovalCard; projectId: string; now: number }) {
  const { card, title, critical, createdAt, approvalId, itemId } = approval;
  return (
    <li className="card" data-state="needs_you">
      <StateWord state="needs_you" />
      {card ? <Heading {...card} /> : <Heading ticket={itemId ?? "Unknown item"} />}
      <p>{title}</p>
      <CriticalWord critical={critical} />
      <Since word="Asked" at={createdAt} now={now} />
      <PullRequest {...card} />
      <p>To see the change and decide, run in the factory's repository:</p>
      <pre>{`node apps/cli/src/main.ts --project ${projectId} approve ${approvalId}`}</pre>
    </li>
  );
}

interface GroupProps {
  readonly title: string;
  readonly none: string;
  /** What stands for a number when there is no card. */
  readonly count: string;
  readonly cards: readonly Card[];
  readonly now: number;
}
function Group({ title, none, count, cards, now }: GroupProps) {
  return (
    <section>
      <h2>
        {title} <span className="count">{cards.length > 0 ? cards.length : count}</span>
      </h2>
      {cards.length === 0 ? (
        <p className="quiet">{none}</p>
      ) : (
        <ul className="cards">
          {cards.map((card) => (
            <ItemCard key={card.itemId} card={card} word="Last change" now={now} />
          ))}
        </ul>
      )}
    </section>
  );
}

function Ended({ cards, now }: { readonly cards: readonly Card[]; readonly now: number }) {
  if (cards.length === 0) return null;
  return (
    <details>
      <summary>
        <span className="endedWord">Ended</span>
        {(["failed", "delivered", "cancelled"] as const).map((state) => {
          const count = cards.filter((card) => card.state === state).length;
          return count > 0 && <StateWord key={state} state={state} count={count} />;
        })}
      </summary>
      <ul className="cards">
        {cards.map((card) => (
          <ItemCard key={card.itemId} card={card} word="Ended" now={now} />
        ))}
      </ul>
    </details>
  );
}

/** Whether something waits for the owner. "Nothing" is said only when all of it was read just now. */
function Approvals({
  board,
  open,
  fresh,
  now,
}: {
  board: Board;
  open: readonly ApprovalCard[];
  fresh: boolean;
  now: number;
}) {
  const { approvals, allApprovals, projectId } = board;
  const known = approvals !== null && allApprovals;
  const note = known
    ? open.length > 0
      ? undefined
      : fresh
        ? "No approval waits for you."
        : "None was waiting then. Whether one waits now is unknown."
    : approvals === null
      ? "Unknown: the inbox can't be read, so an approval may be waiting."
      : "The inbox was not read to its end, so more may be waiting.";
  return (
    <section>
      <h2>
        Waits for your approval{" "}
        <span className="count">{known ? open.length : open.length > 0 ? `${open.length}+` : "?"}</span>
      </h2>
      {open.length > 0 && (
        <ul className="cards wide">
          {open.map((approval) => (
            <Approval key={approval.approvalId} approval={approval} projectId={projectId} now={now} />
          ))}
        </ul>
      )}
      {note !== undefined && <p className={known ? "quiet" : "problem"}>{note}</p>}
    </section>
  );
}

function Shown({ board, problem, now }: { board: Board; problem: Problem | undefined; now: number }) {
  const { approvals, look, underWay, unknown, ended } = viewOf(board, now);
  const fresh = problem === undefined && now - Date.parse(board.asOf) < FRESH_MS;
  const open = approvals.length;
  const among = `None of the ${board.items.length} tickets that were started last`;
  const count = board.older ? "?" : "0";
  useEffect(() => {
    document.title = `${open > 0 ? `(${open}) ` : ""}Factory board`;
  }, [open]);
  return (
    <>
      {/* It stays on the page, so that a screen reader says each new number. */}
      <p role="status" className="spoken">
        {board.approvals && board.allApprovals
          ? `${open} ${open === 1 ? "approval waits" : "approvals wait"} for you`
          : "It is unknown how many approvals wait for you"}
      </p>
      <header>
        <h1>Factory board</h1>
        <p>
          Project <code>{board.projectId}</code>
        </p>
        <p className={fresh ? "quiet" : "problem"}>
          As of <time dateTime={board.asOf}>{clock(board.asOf)}</time>
        </p>
      </header>
      <main>
        {!fresh && (
          <Banner
            className="old"
            status="warning"
            title={`Old: this is how it was ${age(board.asOf, now)}`}
            description={problem === undefined ? "The board asks again." : PROBLEMS[problem]}
          />
        )}
        <Approvals board={board} open={approvals} fresh={fresh} now={now} />
        {board.items.length === 0 && !board.older ? (
          <p className="quiet">No ticket of this project was started yet.</p>
        ) : (
          <>
            <Group
              title="Needs a look"
              none={board.older ? `${among} needs a look. ${OLDER}` : "No ticket is stuck or has a question."}
              count={count}
              cards={look}
              now={now}
            />
            <Group
              title="Under way"
              none={board.older ? `${among} is under way. ${OLDER}` : "Nothing is under way."}
              count={count}
              cards={underWay}
              now={now}
            />
          </>
        )}
        {unknown.length > 0 && <Group title="State unknown" none="" count="" cards={unknown} now={now} />}
        <Queue board={board} fresh={fresh} now={now} />
        <Ended cards={ended} now={now} />
        {board.older && (
          <p className="quiet">
            Only the {board.items.length} tickets that were started last are here. {OLDER} This lists the same ones and
            ends with the command for the next older ones:{" "}
            <code>node apps/cli/src/main.ts --project {board.projectId} list</code>
          </p>
        )}
      </main>
    </>
  );
}

const Alone = ({ children }: { readonly children: ReactNode }) => (
  <main className="alone">
    <h1>Factory board</h1>
    {children}
  </main>
);

export function App() {
  const [connection, signedIn] = useBoard();
  const now = useNow(TICK_MS);
  switch (connection.state) {
    case "loading":
      return (
        <Alone>
          <p role="status">Asking the factory…</p>
        </Alone>
      );
    case "signed_out":
      return <SignIn done={signedIn} />;
    case "failed":
      return (
        <Alone>
          <Banner
            status="warning"
            title="The state of the factory is unknown"
            description={PROBLEMS[connection.problem]}
          />
          <Button label="Load the page again" onClick={() => location.reload()} />
        </Alone>
      );
    case "shown":
      return <Shown board={connection.board} problem={connection.problem} now={now} />;
  }
}
