import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { type ReactNode, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { Board } from "../reads.ts";
import { commandFor, isId } from "./commands.ts";
import type { Asked, BoardController, QueueState, Used } from "./controller.ts";
import { ItemPage } from "./ItemPage.tsx";
import { CriticalWord, focusLinkTo, Heading, Line, PROBLEMS, PullRequest, Since, StateWord } from "./parts.tsx";
import { Queue } from "./Queue.tsx";
import { SignIn } from "./SignIn.tsx";
import type { Problem } from "./source.ts";
import { ThemeSwitch } from "./ThemeSwitch.tsx";
import { type ApprovalCard, age, type Card, clock, sameDay, viewOf, waiting } from "./view.ts";

/** An answer older than this no longer says how it is now. */
const FRESH_MS = 60_000;
/** Who fell silent. The board's own server can be off while the factory runs. */
const STOPPED: Partial<Record<Problem, string>> = {
  offline: "The board stopped answering. ",
  no_answer: "The factory stopped answering. ",
};

/** How old the work is. That an agent is alive can't be seen here, only when the item went a step on. */
function Lasts({ card: { startedAt, at }, now }: { readonly card: Card; readonly now: number }) {
  return (
    <p className="since">
      Started <time dateTime={startedAt}>{age(startedAt, now)}</time>, last step{" "}
      {at === undefined ? "unknown when" : <time dateTime={at}>{age(at, now)}</time>}
    </p>
  );
}

function ItemCard({ card, ended, now }: { readonly card: Card; readonly ended?: boolean; readonly now: number }) {
  return (
    <li className="card" data-state={card.state}>
      <StateWord state={card.state} />
      <Heading {...card} />
      <p>{card.says}</p>
      {card.next && <p>Next: {card.next}</p>}
      {card.note && <p>{card.note}</p>}
      {ended ? <Since word="Ended" at={card.at} now={now} /> : <Lasts card={card} now={now} />}
      <PullRequest {...card} />
    </li>
  );
}

interface ApprovalProps {
  readonly approval: ApprovalCard;
  readonly projectId: string;
  readonly fresh: boolean;
  readonly now: number;
}
function Approval({ approval, projectId, fresh, now }: ApprovalProps) {
  const { card, title, critical, createdAt, approvalId, itemId, decidable } = approval;
  const state = card?.state ?? "needs_you";
  return (
    <li className="card" data-state={state}>
      <StateWord state={state} />
      {card ? <Heading {...card} /> : <Heading itemId={itemId} ticket={itemId ?? "Unknown item"} />}
      {card?.state === "stuck" && <p>{card.says}</p>}
      <p>{title}</p>
      <CriticalWord critical={critical} />
      <Since word="Asked" at={createdAt} now={now} />
      <PullRequest {...card} />
      {itemId !== undefined ? (
        <p>Open it to see the exact change and the command that decides it.</p>
      ) : fresh && decidable ? (
        <Line command={commandFor(projectId, "approve", approvalId)} />
      ) : (
        <p>No command stands here: whether it can be decided now is unknown, or it can't.</p>
      )}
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
            <ItemCard key={card.itemId} card={card} ended={card.state === "failed"} now={now} />
          ))}
        </ul>
      )}
    </section>
  );
}

/** What ended today. It is said only when the end of each is known. */
function today(cards: readonly Card[], now: number, failed: number): string | undefined {
  if (cards.some(({ at }) => at === undefined)) return undefined;
  const count = (state: Card["state"]) =>
    cards.filter((card) => card.state === state && card.at !== undefined && sameDay(card.at, now)).length;
  const cancelled = count("cancelled");
  return `Today: ${count("delivered")} delivered, ${failed} failed${cancelled > 0 ? `, ${cancelled} cancelled` : ""}`;
}

interface EndedProps {
  readonly cards: readonly Card[];
  readonly failedToday: number;
  /** How many tickets were looked at, when there are more. */
  readonly among: number | undefined;
  readonly now: number;
}
function Ended({ cards, failedToday, among, now }: EndedProps) {
  const said = today(cards, now, failedToday);
  const summary = said !== undefined && (
    <span>
      {said}
      {among !== undefined && ` (of the ${among} started last)`}
    </span>
  );
  if (cards.length === 0) return failedToday ? <p>{summary}</p> : null;
  return (
    <details>
      <summary>
        <span className="endedWord">Ended</span>
        {(["failed", "delivered", "cancelled"] as const).map((state) => {
          const count = cards.filter((card) => card.state === state).length;
          return count > 0 && <StateWord key={state} state={state} count={count} />;
        })}
        {summary}
      </summary>
      <ul className="cards">
        {cards.map((card) => (
          <ItemCard key={card.itemId} card={card} ended now={now} />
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
            <Approval key={approval.approvalId} approval={approval} projectId={projectId} fresh={fresh} now={now} />
          ))}
        </ul>
      )}
      {note !== undefined && <p className={known ? "quiet" : "problem"}>{note}</p>}
    </section>
  );
}

function BoardPage({
  board,
  queue,
  onRefreshQueue,
  fresh,
  now: live,
}: {
  readonly board: Board;
  readonly queue: QueueState;
  readonly onRefreshQueue: () => void;
  readonly fresh: boolean;
  readonly now: number;
}) {
  const { approvals, look, underWay, unknown, ended, now } = viewOf(board, live, fresh);
  const need = approvals.length + look.length;
  // As long as the inbox isn't read to its end, there can be more.
  const needed = board.allApprovals ? String(need) : need > 0 ? `${need}+` : "?";
  useEffect(() => {
    document.title = `${needed === "0" ? "" : `(${needed}) `}Factory board`;
  }, [needed]);
  // Only the item that was started last can be open, so an empty group is empty also when older items are not here.
  return (
    <>
      <Approvals board={board} open={approvals} fresh={fresh} now={now} />
      {board.items.length === 0 && !board.older ? (
        <p className="quiet">No ticket of this project was started yet.</p>
      ) : (
        <>
          <Group
            title="Needs you for something else"
            none="No ticket is stuck or has a question."
            cards={look}
            now={now}
          />
          <Group title="Under way" none="Nothing is under way." cards={underWay} now={now} />
        </>
      )}
      {unknown.length > 0 && <Group title="State unknown" none="" cards={unknown} now={now} />}
      <Queue board={board} queue={queue} onRefresh={onRefreshQueue} fresh={fresh} now={live} />
      <Ended
        cards={ended}
        failedToday={look.filter((card) => card.state === "failed").length}
        among={board.older ? board.items.length : undefined}
        now={now}
      />
      {board.older && (
        <section>
          <p className="quiet">
            Here are only the {board.items.length} tickets that were started last. All older ones have ended, because
            only one can be open at a time. In the terminal, page by page:
          </p>
          <Line command={commandFor(board.projectId, "list")} />
        </section>
      )}
    </>
  );
}

/** Reserve the actual height of the sticky notice for keyboard focus and links into the page. */
function measureNotice(notice: HTMLDivElement | null) {
  if (!notice) return;
  const root = document.documentElement.style;
  const measure = () => root.setProperty("--notice-height", `${notice.getBoundingClientRect().height}px`);
  measure();
  const observer = new ResizeObserver(measure);
  observer.observe(notice, { box: "border-box" });
  return () => {
    observer.disconnect();
    root.removeProperty("--notice-height");
  };
}

interface ShownProps {
  readonly signOut: BoardController["signOut"];
  readonly board: Board;
  readonly problem: Problem | undefined;
  readonly itemId: string | undefined;
  readonly approvals: Readonly<Record<string, Asked>>;
  readonly usage: Used;
  readonly queue: QueueState;
  readonly onRefreshQueue: () => void;
  readonly now: number;
}
function SignOut({ signOut }: { readonly signOut: BoardController["signOut"] }) {
  const [leaving, setLeaving] = useState<"idle" | "sending" | "failed">("idle");
  async function leave() {
    setLeaving("sending");
    if (!(await signOut())) setLeaving("failed");
  }
  return (
    <>
      <Button label="Sign out" onClick={leave} isLoading={leaving === "sending"} />
      {leaving === "failed" && <p role="alert">Couldn’t confirm sign-out. Try again.</p>}
    </>
  );
}

function Shown({ board, problem, itemId, approvals, usage, queue, onRefreshQueue, now, signOut }: ShownProps) {
  const fresh = problem === undefined && now - Date.parse(board.asOf) < FRESH_MS;
  const open = waiting(board).length;
  // Whoever comes back to the board goes on where they left it.
  const left = useRef(itemId);
  useEffect(() => {
    if (itemId === undefined && left.current !== undefined) focusLinkTo(left.current);
    left.current = itemId;
  }, [itemId]);
  const Name = itemId === undefined ? "h1" : "p";
  return (
    <>
      {/* It stays on the page, so that a screen reader says each new number. */}
      <p role="status" className="spoken">
        {board.approvals && board.allApprovals
          ? `${open} ${open === 1 ? "approval waits" : "approvals wait"} for you`
          : "It is unknown how many approvals wait for you"}
      </p>
      <header>
        <Name className="name">Factory board</Name>
        <p>
          Project <code>{board.projectId}</code>
        </p>
        <p className={fresh ? "quiet" : "problem"}>
          As of <time dateTime={board.asOf}>{clock(board.asOf)}</time>
        </p>
        <ThemeSwitch />
        <SignOut signOut={signOut} />
      </header>
      <main>
        {!fresh && (
          <Banner
            ref={measureNotice}
            className="old"
            status="warning"
            title={`${problem === undefined ? "" : (STOPPED[problem] ?? "")}This is how it was at ${clock(board.asOf)}.`}
            description={problem === undefined ? "The board asks again." : PROBLEMS[problem]}
          />
        )}
        {itemId === undefined ? (
          <BoardPage board={board} queue={queue} onRefreshQueue={onRefreshQueue} fresh={fresh} now={now} />
        ) : !isId(itemId) ? (
          <>
            <a href="#/">Back to the board</a>
            <h1>This address names no item</h1>
          </>
        ) : (
          <ItemPage
            key={itemId}
            itemId={itemId}
            board={board}
            approvals={approvals}
            usage={usage}
            fresh={fresh}
            now={now}
          />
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

export function App({ controller }: { readonly controller: BoardController }) {
  const { connection, now, itemId, approvals, usage, queue } = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
  );
  useEffect(() => {
    if (connection.state !== "shown") document.title = "Factory board";
  }, [connection.state]);
  switch (connection.state) {
    case "loading":
      return (
        <Alone>
          <p role="status">Asking the factory…</p>
        </Alone>
      );
    case "signed_out":
      return <SignIn signIn={controller.signIn} ended={connection.ended === true} />;
    case "failed":
      return (
        <Alone>
          <Banner
            status="warning"
            title="The state of the factory is unknown"
            description={PROBLEMS[connection.problem]}
          />
          {connection.problem === "login_refused" ? (
            <SignOut signOut={controller.signOut} />
          ) : (
            <Button label="Load the page again" onClick={() => location.reload()} />
          )}
        </Alone>
      );
    case "shown":
      return (
        <Shown
          key={connection.board.projectId}
          signOut={controller.signOut}
          board={connection.board}
          problem={connection.problem}
          itemId={itemId}
          approvals={approvals}
          usage={usage}
          queue={queue}
          onRefreshQueue={controller.refreshQueue}
          now={now}
        />
      );
  }
}
