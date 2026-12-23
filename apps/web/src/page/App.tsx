import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { type ReactNode, useEffect } from "react";
import type { Board, Critical } from "../reads.ts";
import { type Problem, useBoard, useNow } from "./connection.ts";
import { SignIn } from "./SignIn.tsx";
import { type ApprovalCard, age, type Card, looks, type State, viewOf } from "./view.ts";

/** An answer older than this no longer says how it is now. */
const FRESH_MS = 60_000;
const TICK_MS = 5_000;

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
  readonly cards: readonly Card[];
  readonly now: number;
}
function Group({ title, none, cards, now }: GroupProps) {
  return (
    <section>
      <h2>
        {title} <span className="count">{cards.length}</span>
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
  useEffect(() => {
    document.title = `${open > 0 ? `(${open}) ` : ""}Factory board`;
  }, [open]);
  return (
    <>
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
            <Group title="Needs a look" none="No ticket here is stuck or has a question." cards={look} now={now} />
            <Group title="Under way" none="Nothing is under way." cards={underWay} now={now} />
          </>
        )}
        {unknown.length > 0 && <Group title="State unknown" none="" cards={unknown} now={now} />}
        <Ended cards={ended} now={now} />
        {board.older && (
          <p className="quiet">
            Only the {board.items.length} tickets that were started last are here. An older one can still be open. This
            lists them all: <code>node apps/cli/src/main.ts --project {board.projectId} list</code>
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
