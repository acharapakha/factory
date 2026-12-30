// The owner's own layer over HTTP: what is there, one more entry, and taking a change back.
import {
  type ClientPrincipal,
  type OwnChange,
  type OwnList,
  validateAddOwnInput,
  validateUndoOwnInput,
} from "@acharapakha/factory-contracts";
import { acceptedOwn, addOwn, listOwn, type OwnKind, undoOwn } from "@acharapakha/factory-platform/own";
import { type Binding, type CheckCommand, OperationProblem } from "./http.ts";

type Git = Parameters<typeof listOwn>[1];

/** The entries, each with whether it is on. A connector or tool waits until the owner accepts exactly its files. */
async function entriesWithState(root: string, git: Git) {
  const entries = await listOwn(root, git);
  const accepted = new Set<string>();
  if (entries.some(({ kind }) => kind === "connector" || kind === "tool"))
    for (const group of ["work-source", "worker-runtime", "code-host", "tool"] as const)
      for (const { name, digest } of (
        await (group === "tool" ? acceptedOwn(root, group, git) : acceptedOwn(root, group))
      ).accepted)
        accepted.add(`${group === "tool" ? "tool" : "connector"} ${name} ${digest}`);
  return entries.map(({ kind, name, digest, commit, time, why }) => {
    const waits = (kind === "connector" || kind === "tool") && !accepted.has(`${kind} ${name} ${digest}`);
    return { kind, name, state: waits ? ("waiting" as const) : ("on" as const), commit, time, why };
  });
}

/** Every error of the own layer is one sentence for the owner, without a path. */
const refused = (error: unknown) => {
  if (!(error instanceof Error)) throw error;
  return { variant: "refused" as const, reason: error.message };
};

export function ownBindings(
  root: string,
  ownsInstance: (who: ClientPrincipal) => Promise<boolean>,
  git?: Git,
): readonly Binding[] {
  /** The owner in person: no chat, no program with a login of its own and no agent. */
  const isOwner = async (caller: ClientPrincipal) => caller.verifiedOwnerChannel && (await ownsInstance(caller));

  /** Nothing is written unscanned, or for a login that ended during the scan. */
  async function mayWrite(check: CheckCommand | undefined, checkLogin: CheckCommand | undefined) {
    if (!check || !checkLogin) throw new OperationProblem("POLICY_STORE_UNAVAILABLE");
    await check();
    await checkLogin();
  }

  const list: Binding[1] = async (caller): Promise<OwnList | undefined> => {
    if (!(await isOwner(caller))) return;
    const answer = await entriesWithState(root, git).then(
      (entries) => ({ variant: "listed" as const, entries }),
      refused,
    );
    return { answer };
  };

  const add: Binding[1] = async (caller, input, _params, _stepUp, check, _clean, checkLogin) => {
    if (!(await isOwner(caller))) return;
    if (!validateAddOwnInput(input)) throw new OperationProblem("invalid_request");
    await mayWrite(check, checkLogin);
    const { requestId, kind, name, why } = input;
    const files = input.files.map(({ path, content, executable }) => ({ path, bytes: content, executable }));
    // The own layer refuses a kind that it doesn't know.
    const answer = await addOwn(root, { kind: kind as OwnKind, name, files, why }, git).then(
      (commit) => (commit ? { variant: "changed" as const, commit } : { variant: "unchanged" as const }),
      refused,
    );
    return { requestId, answer } satisfies OwnChange;
  };

  const undo: Binding[1] = async (caller, input, _params, _stepUp, check, _clean, checkLogin) => {
    if (!(await isOwner(caller))) return;
    if (!validateUndoOwnInput(input)) throw new OperationProblem("invalid_request");
    await mayWrite(check, checkLogin);
    const answer = await undoOwn(root, input.commit, git).then(
      (commit) => ({ variant: "changed" as const, commit }),
      refused,
    );
    return { requestId: input.requestId, answer } satisfies OwnChange;
  };

  return [
    ["ListOwn", list],
    ["AddOwn", add],
    ["UndoOwn", undo],
  ];
}
