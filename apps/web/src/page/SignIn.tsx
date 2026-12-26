import { Button } from "@astryxdesign/core/Button";
import { TextInput } from "@astryxdesign/core/TextInput";
import { type FormEvent, useState } from "react";
import { keepKey } from "./connection.ts";

const PROBLEMS: Readonly<Record<string, string>> = {
  wrong_code: "This code is not right. Look at it again.",
  no_code: "There is no valid code now: it was used, is too old or was tried too often. Make a new one.",
  offline:
    "The board doesn't answer. The terminal in which pnpm factory:up runs says why. If it doesn't run, start it.",
};

async function send(code: string): Promise<string | undefined> {
  try {
    const response = await fetch("/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code }),
    });
    const { key, problem } = await response.json();
    if (response.ok) keepKey(key);
    return response.ok ? undefined : problem;
  } catch {
    return "offline";
  }
}

export function SignIn({ done }: { readonly done: () => void }) {
  const [code, setCode] = useState("");
  const [problem, setProblem] = useState<string>();
  const [sending, setSending] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (sending || code.trim() === "") return;
    setSending(true);
    const answer = await send(code);
    setSending(false);
    if (answer === undefined) return done();
    setProblem(PROBLEMS[answer] ?? "The board refused this. Load the page again.");
  };
  return (
    <main className="alone">
      <h1>Factory board</h1>
      <p>
        Make a one-time code in the folder of the factory's repository and enter it here. This browser then stays signed
        in for 30 days.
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
