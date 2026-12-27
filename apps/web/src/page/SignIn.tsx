import { Button } from "@astryxdesign/core/Button";
import { TextInput } from "@astryxdesign/core/TextInput";
import { type FormEvent, useState } from "react";
import type { SignInResult } from "./source.ts";

const PROBLEMS: Readonly<Record<string, string>> = {
  wrong_code: "This code is not right. Look at it again.",
  no_code: "There is no valid code now: it was used, is too old or was tried too often. Make a new one.",
  offline:
    "The board doesn't answer. The terminal in which pnpm factory:up runs says why. If it doesn't run, start it.",
};

export function SignIn({
  signIn,
  ended,
}: {
  readonly signIn: (code: string) => Promise<SignInResult>;
  readonly ended: boolean;
}) {
  const [code, setCode] = useState("");
  const [problem, setProblem] = useState<string>();
  const [sending, setSending] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (sending || code.trim() === "") return;
    setSending(true);
    const answer = await signIn(code);
    if (answer.ok) return;
    setSending(false);
    setProblem(PROBLEMS[answer.problem] ?? "The board refused this. Load the page again.");
  };
  return (
    <main className="alone">
      <h1>Factory board</h1>
      {ended && <p role="status">Your session has ended. Sign in to pick up where you left off.</p>}
      <p>
        Make a one-time code in the folder of the factory's repository and enter it here. With browser storage enabled,
        you stay signed in for 30 days.
      </p>
      <pre>pnpm factory:board</pre>
      <form onSubmit={submit}>
        <TextInput
          label="One-time code"
          value={code}
          onChange={setCode}
          autoComplete="one-time-code"
          hasSpellCheck={false}
          hasAutoFocus
          controlClassName="field"
        />
        <p role="alert" className="problem">
          {problem}
        </p>
        <Button type="submit" variant="primary" label="Sign in" isLoading={sending} />
      </form>
    </main>
  );
}
