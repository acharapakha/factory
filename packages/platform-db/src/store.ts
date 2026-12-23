import { type ActorRef, validateProjectId } from "@acharapakha/factory-contracts";
import { err, ok, type ProjectId, type Result } from "@acharapakha/factory-contracts/kernel";
import { instanceProject } from "./directory.ts";
import {
  type Authority,
  authorize,
  connect,
  isProject,
  type Options,
  type ProjectTx,
  principalKey,
  TransactionError,
  type Tx,
} from "./transaction.ts";

/** Access to one project, as resolved for one caller. Only the store that issued it accepts it. */
export interface ProjectContext {
  readonly projectId: ProjectId;
}

export function openStore(options: Options, grant: "grant" | "setup" = "grant") {
  const { close, transact } = connect(options);
  const issued = new WeakMap<ProjectContext, Authority & { readonly version: string }>();
  return {
    close,
    withMachineTx: <T>(fn: (tx: Tx) => Promise<T>): Promise<T> =>
      transact(
        "",
        async () => ({ readOnly: false }),
        (tx) => fn(tx),
      ),

    /** A missing project and one the caller may not open give the same answer. */
    async resolveScope(principal: ActorRef, ref: string): Promise<Result<ProjectContext, "not_found">> {
      const key = principalKey(principal);
      const projectId = ref === "_instance" ? instanceProject : ref;
      if (!key || !isProject(projectId) || !validateProjectId(projectId)) return err("not_found");
      const authority: Authority = {
        principal: key,
        source: principal.kind === "connector" ? "binding" : grant,
        project: projectId,
      };
      try {
        const version = await transact(
          "",
          (run) => authorize(run, authority),
          async (_tx, held) => held.version,
        );
        const context = Object.freeze({ projectId });
        issued.set(context, { ...authority, version });
        return ok(context);
      } catch (error) {
        if (error instanceof TransactionError && error.code === "not_found") return err("not_found");
        throw error;
      }
    },

    /**
     * With `snapshot` every read sees the same commit. `read` can write nothing. `write` fails with `conflict` when it
     * meets a row that another transaction committed since.
     */
    async withProjectTx<T>(
      context: ProjectContext,
      fn: (tx: ProjectTx) => Promise<T>,
      snapshot?: "read" | "write",
    ): Promise<T> {
      const authority = issued.get(context);
      if (!authority) throw new TransactionError("not_found");
      return transact(
        authority.project,
        async (run) => {
          const current = await authorize(run, authority);
          // A grant that was revoked and issued again needs a new context.
          if (current.version !== authority.version) throw new TransactionError("not_found");
          return snapshot === "read" ? { ...current, readOnly: true } : current;
        },
        (tx) => fn(tx),
        snapshot ? "repeatable read" : "read committed",
      );
    },
  };
}
