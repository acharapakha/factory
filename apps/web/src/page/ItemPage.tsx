import { Button } from "@astryxdesign/core/Button";
import { memo, type ReactNode, useEffect, useRef, useState } from "react";
import type { ApprovalDetail, Board, Change, OpenApproval } from "../reads.ts";
import { useApproval } from "./connection.ts";
import { CriticalWord, PROGRAM, PullRequest, Since, StateWord } from "./parts.tsx";
import { itemOf } from "./view.ts";

function Command({ line }: { readonly line: string }) {
  const [said, say] = useState("");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(line);
      say("Copied.");
    } catch {
      say("The browser doesn't allow it. Select the command and copy it.");
    }
  };
  return (
    <div className="command">
      <pre>{line}</pre>
      <Button label="Copy the command" onClick={copy} />
      <span role="status">{said}</span>
    </div>
  );
}

const Warning = ({ children }: { readonly children: ReactNode }) => <p className="warn">{children}</p>;

/** Text that others wrote. Each line is a block of its own, so the rest of a long one never looks like the next. */
const Lines = ({ lines }: { readonly lines: readonly string[] }) => (
  <div className="lines">
    {lines.map((line, index) => (
      // biome-ignore lint/suspicious/noArrayIndexKey: the lines never change places
      <div key={index} data-sign={line.startsWith("BINARY FILE: ") ? "!" : /^[-+!@]/.exec(line)?.[0]}>
        {line || " "}
      </div>
    ))}
  </div>
);

const NO_CHANGE = {
  none: "This approval names no single change, so there is none to show.",
  unreadable: "The change can't be read at the moment, so nothing of it is shown. The page asks again.",
  differs: "What the factory sent is not the change that this approval is about, so nothing of it is shown.",
} as const;

/** A long change is drawn once and not with every tick of the page's clock. */
const ExactChange = memo(({ change, whole }: { readonly change: Change; readonly whole: string }) => {
  if (change.state !== "shown") return <Warning>{NO_CHANGE[change.state]}</Warning>;
  const { lines, leftOut, writtenOut, binaryFiles, byteCount, commit } = change;
  const cut = leftOut > 0 && (
    <>
      <Warning>
        <strong>Not the whole change.</strong> Only the first {lines.length} of {lines.length + leftOut} lines are here.
        Read all of it with:
      </Warning>
      <pre>{whole}</pre>
    </>
  );
  return (
    <>
      {cut}
      {binaryFiles > 0 && (
        <Warning>
          <strong>Not shown:</strong> the content of {binaryFiles} binary {binaryFiles === 1 ? "file" : "files"}. The
          text BINARY FILE stands in {binaryFiles === 1 ? "its" : "their"} place.
        </Warning>
      )}
      {writtenOut > 0 && (
        <p>
          Hidden signs, and bytes that are no text, are written out in {writtenOut}{" "}
          {writtenOut === 1 ? "line" : "lines"}. Such a line starts with <code>!</code>. There <code>\t</code>,{" "}
          <code>\r</code>, <code>{"\\u{202e}"}</code> and <code>{"\\x{ff}"}</code> stand for such signs, and{" "}
          <code>{"\\\\"}</code> for one backslash.
        </p>
      )}
      <Lines lines={lines} />
      {cut || (
        <p>
          End of the change: {byteCount} bytes of commit <code>{commit}</code>.
        </p>
      )}
    </>
  );
});

const Request = memo(({ detail }: { readonly detail: ApprovalDetail }) => {
  const { title, would, untrusted, critical, steps, evidence } = detail;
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
      <h4>Approving would</h4>
      {untrusted && <p>Parts of this come from the ticket and the agent. They stand in quotes.</p>}
      <Lines lines={would.split("\n")} />
      <details>
        <summary>Steps and evidence</summary>
        <Lines
          lines={[
            ...steps.flatMap(({ id, action, target, revision, commit, conditions }) => [
              `Step ${id}: ${action} on ${target}`,
              `  Revision: ${revision ?? "None"}`,
              `  Commit: ${commit ?? "None"}`,
              `  Conditions: ${conditions}`,
            ]),
            ...evidence.map(({ name, digest }) => `${name} (${digest})`),
          ]}
        />
      </details>
    </>
  );
});

interface DecideProps {
  readonly detail: ApprovalDetail;
  readonly decidable: boolean;
  readonly fresh: boolean;
  readonly line: (verb: string) => string;
}
/** The command stands here only while the request waits as far as anyone knows, and its change can be read. */
function Decide({ detail, decidable, fresh, line }: DecideProps) {
  const { change, critical, scopeDigest } = detail;
  if (!fresh) return <Warning>Whether this still waits is unknown at the moment, so no command stands here.</Warning>;
  if (!decidable)
    return <Warning>The factory takes no decision on this now. The text above says why, if it is known.</Warning>;
  if (change.state !== "shown") return <Warning>Don't approve what you can't read. No command stands here.</Warning>;
  return (
    <>
      {change.leftOut > 0 && (
        <Warning>You have not seen the whole change here: {change.leftOut} lines are missing.</Warning>
      )}
      {critical.state !== "not_critical" && <CriticalWord critical={critical} />}
      <p>Run this in the factory's repository. It shows the request again and asks before it approves.</p>
      <Command line={line("approve")} />
      <p>It must ask about this digest. If it names another one, the request has changed: don't approve it.</p>
      <pre>{scopeDigest}</pre>
      <p>To reject it instead, which ends the work on this ticket:</p>
      <pre>{`${line("reject")} "<reason>"`}</pre>
    </>
  );
}

interface ApprovalProps {
  readonly approval: OpenApproval;
  readonly projectId: string;
  readonly fresh: boolean;
  readonly now: number;
}
function Approval({ approval, projectId, fresh, now }: ApprovalProps) {
  const { approvalId, scopeDigest, createdAt, decidable } = approval;
  const asked = useApproval(approvalId, scopeDigest);
  const line = (verb: string) => `${PROGRAM} --project ${projectId} ${verb} ${approvalId}`;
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
        <Since word="Asked" at={createdAt} now={now} />
        <Request detail={detail} />
      </section>
      <section>
        <h2>The exact change</h2>
        <ExactChange change={detail.change} whole={line("diff")} />
      </section>
      <section>
        <h2>Decide</h2>
        <Decide detail={detail} decidable={decidable} fresh={fresh} line={line} />
      </section>
    </>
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
  const { card, startedAt, mergedAs, open } = itemOf(board, itemId, now);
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
  // What stood here first. Whoever read it has to hear that it is gone.
  const [first, setFirst] = useState<string>();
  const present = open[0]?.scopeDigest;
  if (first === undefined && present !== undefined) setFirst(present);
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
            <Since word="Last change" at={card.at} now={now} />
            <Since word="Started" at={startedAt} now={now} />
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
        <p className="quiet">
          All of it in words:{" "}
          <code>
            {PROGRAM} --project {projectId} status {itemId}
          </code>
        </p>
      </section>
      <div role="status">
        {first !== undefined && first !== present && approvals && (
          <Warning>
            {present === undefined
              ? "The request that stood here no longer waits. Don't use its command any more."
              : "The request changed while this page was open. Below stands the new one. Read it again."}
          </Warning>
        )}
      </div>
      {!(approvals && allApprovals) && (
        <p className="problem">Unknown: the inbox can't be read in full, so an approval may be waiting.</p>
      )}
      {open.map((approval) => (
        <Approval
          key={`${approval.approvalId} ${approval.scopeDigest}`}
          approval={approval}
          projectId={projectId}
          fresh={fresh}
          now={now}
        />
      ))}
    </>
  );
}
