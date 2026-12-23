import { Button } from "@astryxdesign/core/Button";
import { memo, useCallback, useEffect, useRef, useState } from "react";
import type { ApprovalDetail, Board, Change, OpenApproval } from "../reads.ts";
import { filesNamed, warningsIn } from "./card-lines.ts";
import { commandFor } from "./commands.ts";
import { useApproval, useUsage } from "./connection.ts";
import { type DiffLine, readDiff } from "./diff.ts";
import { CriticalWord, Line, PullRequest, placeOn, Since, StateWord, Warning } from "./parts.tsx";
import { usageLines } from "./usage-text.ts";
import { clock, itemOf } from "./view.ts";

function Command({ command, label }: { readonly command: string | undefined; readonly label: string }) {
  const [said, say] = useState("");
  if (command === undefined) return <Line command={command} />;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(command);
      say("Copied.");
    } catch {
      say("The browser doesn't allow it. Select the command and copy it.");
    }
  };
  return (
    <div className="command">
      <Line command={command} />
      <Button label={label} onClick={copy} />
      <span role="status">{said}</span>
    </div>
  );
}

/**
 * A line of the factory that quotes a text of several lines. Each of these begins a new one here, after the written-out
 * end of the one before. It stands behind an edge, so it never looks like a line of the factory.
 */
function Quoted({ text }: { readonly text: string }) {
  // Two backslashes are one that was in the text, so an `n` after them ends no line.
  const [first, ...others] = text.split(/(?<=(?<!\\)(?:\\\\)*\\n)/);
  return (
    <>
      {first}
      {others.map((part, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: the parts never change places
        <span key={index} className="part">
          {part}
        </span>
      ))}
    </>
  );
}

interface Row extends DiffLine {
  readonly id?: string;
}
/** Text that others wrote. Each line is a block of its own, so the rest of a long one never looks like the next. */
const Lines = ({ rows, parts }: { readonly rows: readonly Row[]; readonly parts?: boolean }) => (
  <div className={parts ? "lines prose" : "lines"}>
    {rows.map(({ text, sign, file, id }, index) => (
      // biome-ignore lint/suspicious/noArrayIndexKey: the lines never change places
      <div key={index} id={id} data-sign={sign} data-file={file}>
        {parts ? <Quoted text={text} /> : text || " "}
      </div>
    ))}
  </div>
);

/** What the owner has to know before a decision: each warning of the request, and whether it fits the change. */
function OpenPoints({ detail: { would, critical, change } }: { readonly detail: ApprovalDetail }) {
  const warns = warningsIn(would, critical.state === "critical");
  const points = would.filter((_, index) => warns[index]);
  const named = filesNamed(would);
  if (change.state === "shown" && named !== change.fileCount)
    points.push(
      `The request ${named === undefined ? "doesn't say how many files it changes" : `speaks of ${named} changed files`}, and the change has ${change.fileCount}. Don't approve it before you know why.`,
    );
  if (points.length === 0) return null;
  return (
    <div className="warn">
      <strong>Know this before you decide</strong>
      <ul className="points">
        {points.map((point, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: the points never change places
          <li key={index}>{point}</li>
        ))}
      </ul>
    </div>
  );
}

const NO_CHANGE = {
  none: "This approval names no single change, so there is none to show.",
  unreadable: "The change can't be read at the moment, so nothing of it is shown. The page asks again.",
  differs: "What the factory sent is not the change that this approval is about, so nothing of it is shown.",
} as const;

interface Place {
  readonly itemId: string;
  /** Which of the item's open requests it is, from 1. */
  readonly request: number;
}
/** A long change is drawn once and not with every tick of the page's clock. */
const ExactChange = memo(({ change, itemId, request }: { readonly change: Change } & Place) => {
  if (change.state !== "shown") return <Warning>{NO_CHANGE[change.state]}</Warning>;
  const { lines, leftOut, writtenOut, binaryFiles, byteCount, commit } = change;
  const all = lines.length + leftOut;
  const { rows, files } = readDiff(lines);
  return (
    <>
      {leftOut > 0 && (
        <Warning>
          <strong>Not the whole change.</strong> Only the first {lines.length} of {all} lines are here. The command that
          shows all of it stands below them.
        </Warning>
      )}
      {binaryFiles > 0 && (
        <Warning>
          <strong>Not shown:</strong> the content of {binaryFiles} binary {binaryFiles === 1 ? "file" : "files"}. The
          text BINARY FILE stands in {binaryFiles === 1 ? "its" : "their"} place.
        </Warning>
      )}
      {writtenOut > 0 && (
        <p>
          Hidden characters, and bytes that are no text, are written out in {writtenOut}{" "}
          {writtenOut === 1 ? "line" : "lines"}. Such a line starts with <code>!</code>. There <code>\t</code>,{" "}
          <code>\r</code>, <code>{"\\u{202e}"}</code> and <code>{"\\x{ff}"}</code> stand for such characters, and{" "}
          <code>{"\\\\"}</code> for one backslash.
        </p>
      )}
      <nav aria-label="The change">
        <h3>
          {files.length} {files.length === 1 ? "file" : "files"}
          {leftOut > 0 && " in the lines that are here"}
        </h3>
        <ol className="files">
          {files.map((name, index) => {
            const place = placeOn(itemId, request, index + 1);
            return (
              <li key={place}>
                <a href={`#${place}`}>
                  <code>{name}</code>
                </a>
              </li>
            );
          })}
        </ol>
        <a href={`#${placeOn(itemId, request)}`}>Go to “Decide”</a>
      </nav>
      <Lines
        rows={rows.map((row) => (row.file === undefined ? row : { ...row, id: placeOn(itemId, request, row.file) }))}
      />
      {leftOut > 0 ? (
        <p>
          The change goes on after line {lines.length} of {all}.
        </p>
      ) : (
        <p>
          End of the change: {byteCount} bytes of commit <code>{commit}</code>.
        </p>
      )}
    </>
  );
});

const Request = memo(({ detail }: { readonly detail: ApprovalDetail }) => {
  const { title, would, untrusted, critical, steps, evidence } = detail;
  const warns = warningsIn(would, critical.state === "critical");
  return (
    <>
      <h3>{title}</h3>
      <CriticalWord critical={critical} />
      {critical.state === "critical" && (
        <ul className="subjects" aria-label="What makes it critical">
          {critical.hits.flatMap(({ rule, subjects, subjectCount }) => [
            ...subjects.map((subject) => (
              <li key={`${rule} ${subject}`}>
                <code>{subject}</code>
              </li>
            )),
            ...(subjectCount > subjects.length ? [<li key={rule}>and {subjectCount - subjects.length} more</li>] : []),
          ])}
        </ul>
      )}
      <OpenPoints detail={detail} />
      <h4>Approving would</h4>
      {untrusted && <p>Parts of this come from the ticket and the agent. They stand in quotes.</p>}
      <Lines parts rows={would.map((text, index) => ({ text, ...(warns[index] && { sign: "!" }) }))} />
      <details>
        <summary>Steps and evidence</summary>
        <Lines
          rows={[
            ...steps.flatMap(({ id, action, target, revision, commit, conditions }) => [
              `Step ${id}: ${action} on ${target}`,
              `  Revision: ${revision ?? "None"}`,
              `  Commit: ${commit ?? "None"}`,
              `  Conditions: ${conditions}`,
            ]),
            ...evidence.map(({ name, digest }) => `${name} (${digest})`),
          ].map((text) => ({ text }))}
        />
      </details>
    </>
  );
});

interface DecideProps {
  readonly detail: ApprovalDetail;
  readonly decidable: boolean;
  readonly fresh: boolean;
  readonly line: (verb: "approve" | "reject" | "diff") => string | undefined;
}
/** The command stands here only while the request waits as far as anyone knows, and its change can be read. */
function Decide({ detail, decidable, fresh, line }: DecideProps) {
  const { change, critical, scopeDigest } = detail;
  if (!fresh) return <Warning>Whether this still waits is unknown at the moment, so no command stands here.</Warning>;
  if (!decidable || !detail.decidable)
    return <Warning>The factory takes no decision on this now. The text above says why, if it is known.</Warning>;
  if (change.state !== "shown") return <Warning>Don't approve what you can't read. No command stands here.</Warning>;
  return (
    <>
      {change.leftOut > 0 && (
        <>
          <Warning>
            You have not seen the whole change here: {change.leftOut} lines are missing. Read all of it first:
          </Warning>
          <Command command={line("diff")} label="Copy the command that shows all" />
        </>
      )}
      {critical.state !== "not_critical" && <CriticalWord critical={critical} />}
      <OpenPoints detail={detail} />
      <p>Run this in the factory's repository. It shows the request again and asks before it approves.</p>
      <Command command={line("approve")} label="Copy the command" />
      <p>It must ask about this digest. If it names another one, the request has changed: don't approve it.</p>
      <pre>{scopeDigest}</pre>
      <p>
        To reject it instead, add your reason in quotes to this. It rejects at once, without asking, and ends the work
        on this ticket.
      </p>
      <Command command={line("reject")} label="Copy the command to reject" />
    </>
  );
}

interface ApprovalProps extends Place {
  readonly approval: OpenApproval;
  readonly projectId: string;
  readonly fresh: boolean;
  /** Called with the digest of the change, once it was read. */
  readonly onChange: (request: string, digest: string) => void;
}
function Approval({ approval, projectId, itemId, request, fresh, onChange }: ApprovalProps) {
  const { approvalId, scopeDigest, decidable } = approval;
  const asked = useApproval(approval);
  const digest =
    asked.state === "read" && asked.detail.change.state === "shown" ? asked.detail.change.digest : undefined;
  useEffect(() => {
    if (digest !== undefined) onChange(`${approvalId} ${scopeDigest}`, digest);
  }, [approvalId, scopeDigest, digest, onChange]);
  const line: DecideProps["line"] = (verb) => commandFor(projectId, verb, approvalId);
  const title = <h2>{fresh ? "Waits for your approval" : "Waited for your approval"}</h2>;
  if (asked.state !== "read")
    return (
      <section>
        {title}
        <p role="status" className={asked.state === "loading" ? "quiet" : "problem"}>
          {asked.state === "loading"
            ? "Reading what is asked…"
            : "What is asked can't be read at the moment. The page asks again."}
        </p>
      </section>
    );
  const { detail } = asked;
  return (
    <>
      <section>
        {title}
        <Request detail={detail} />
      </section>
      <section>
        <h2>The exact change</h2>
        <ExactChange change={detail.change} itemId={itemId} request={request} />
      </section>
      <section>
        <h2 id={placeOn(itemId, request)}>Decide</h2>
        <Decide detail={detail} decidable={decidable} fresh={fresh} line={line} />
      </section>
    </>
  );
}

/** In the terminal's words. Like there, nothing is said before the first agent has begun. */
function Usage({ itemId, step }: { readonly itemId: string; readonly step: string }) {
  const used = useUsage(itemId, step);
  if (used.state !== "read")
    return (
      <p className="quiet">
        {used.state === "loading"
          ? "Reading the agent time and tokens…"
          : "Agent time and tokens: Unknown. They can't be read. Reload the page to ask again."}
      </p>
    );
  const lines = usageLines(used.usage);
  if (lines.length === 0) return null;
  return (
    <p className="quiet">
      {lines.join(". ")}. Read at {clock(used.at)}.
    </p>
  );
}

interface Props {
  readonly itemId: string;
  readonly board: Board;
  readonly fresh: boolean;
  readonly now: number;
}
/** One item and its approval. The board says what still waits, and a request is shown only as long as it does. */
export function ItemPage({ itemId, board, fresh, now }: Props) {
  const { card, step, mergedAs, open } = itemOf(board, itemId, now);
  const { approvals, allApprovals, projectId } = board;
  const name = card?.ticket ?? itemId;
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    scrollTo(0, 0);
    heading.current?.focus();
  }, []);
  useEffect(() => {
    document.title = `${name} · Factory board`;
  }, [name]);
  // What stood here just before. Whoever read it has to hear that it is gone. That none is left is known only from an
  // inbox that was read to its end.
  const present = open.map(({ approvalId, scopeDigest }) => `${approvalId} ${scopeDigest}`);
  const known = present.length > 0 || (approvals !== null && allApprovals);
  const [seen, setSeen] = useState<{ readonly now: readonly string[]; readonly gone?: string }>({ now: [] });
  if (known && present.join() !== seen.now.join()) {
    const gone = [...seen.now, seen.gone].find((each) => each !== undefined && !present.includes(each));
    setSeen({ now: present, ...(gone !== undefined && { gone }) });
  }
  const { gone } = seen;
  // The change of each request that was read here, by its digest.
  const [changes, setChanges] = useState<Readonly<Record<string, string>>>({});
  const onChange = useCallback((request: string, digest: string) => {
    setChanges((before) => ({ ...before, [request]: digest }));
  }, []);
  const [before, after] = [gone, present.length === 1 ? present[0] : undefined].map((key) => key && changes[key]);
  const said =
    before && after
      ? before === after
        ? " The code change is the same. Something else in the request is different."
        : " The code change is different."
      : "";
  // The notice takes the focus, because what had it may be gone.
  const notice = useRef<HTMLDivElement>(null);
  const shows = gone !== undefined && known;
  const requests = present.join();
  // biome-ignore lint/correctness/useExhaustiveDependencies: each new request is told anew
  useEffect(() => {
    if (shows) notice.current?.focus();
  }, [shows, requests]);
  return (
    <>
      <a href="#/">Back to the board</a>
      <section>
        {card && <StateWord state={card.state} />}
        <h1 ref={heading} tabIndex={-1}>
          <code>{name}</code> {card?.title}
        </h1>
        {card ? (
          <>
            {card.says && <p>{card.says}</p>}
            {card.way === "resume" && fresh && (
              <>
                <p>To let it go on, run this in the factory's repository:</p>
                <Command command={commandFor(projectId, "resume", itemId)} label="Copy the command" />
              </>
            )}
            {card.way && fresh && (
              <>
                <p>
                  {card.way === "resume"
                    ? "To end the item instead, at once and for good:"
                    : "All you can do about it for now is to end the item. This does it at once and for good:"}
                </p>
                <Line command={commandFor(projectId, "cancel", itemId)} />
              </>
            )}
            <div className="times">
              <Since word="Started" at={card.startedAt} now={now} />
              <Since
                word={["delivered", "failed", "cancelled"].includes(card.state) ? "Ended" : "Last step"}
                at={card.at}
                now={now}
              />
              {open.map(({ approvalId, createdAt }) => (
                <Since key={approvalId} word="Asked" at={createdAt} now={now} />
              ))}
            </div>
            {step !== undefined && <Usage itemId={itemId} step={step} />}
            <PullRequest {...card} />
            {mergedAs !== undefined && (
              <p>
                Merged as <code>{mergedAs}</code>
              </p>
            )}
          </>
        ) : (
          <p className="problem">
            This item is not among the {board.items.length} tickets that were started last, so its state is not here.
          </p>
        )}
      </section>
      <div role="status" className="notice" ref={notice} tabIndex={-1}>
        {shows && (
          <Warning>
            {open.length === 0
              ? "The request that stood here no longer waits. Don't use its command any more."
              : "The request changed while this page was open. Below stands the new one. Read it again."}
            {open.length > 0 && said}
          </Warning>
        )}
      </div>
      {!(approvals && allApprovals) && (
        <p className="problem">Unknown: the inbox can't be read in full, so an approval may be waiting.</p>
      )}
      {open.map((approval, index) => (
        <Approval
          key={`${approval.approvalId} ${approval.scopeDigest}`}
          approval={approval}
          itemId={itemId}
          request={index + 1}
          projectId={projectId}
          fresh={fresh}
          onChange={onChange}
        />
      ))}
      <section>
        <p className="quiet">More in the terminal:</p>
        <Line command={commandFor(projectId, "status", itemId)} />
      </section>
    </>
  );
}
