import { type ActorRef, validateProjectId } from "@acharapakha/factory-contracts";
import { err, ok, type ProjectId, type Result } from "@acharapakha/factory-contracts/kernel";
import { instanceProject } from "./directory.ts";
import { openProjects } from "./statements/core.ts";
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
  const issued = new WeakMap<ProjectContext, Authority & { readonly version: string; readonly owner: boolean }>();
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
        const { version, owner } = await transact(
          "",
          (run) => authorize(run, authority),
          async (_tx, held) => held,
        );
        const context = Object.freeze({ projectId });
        issued.set(context, { ...authority, version, owner });
        return ok(context);
      } catch (error) {
        if (error instanceof TransactionError && error.code === "not_found") return err("not_found");
        throw error;
      }
    },

    /** Whether the caller owns the project. A member may open it, too. */
    isOwner: (context: ProjectContext) => issued.get(context)?.owner === true,

    /** The projects a person, an agent or a service has a grant on. With `owned` only those it owns. */
    async listProjects(principal: ActorRef, owned = false): Promise<readonly ProjectId[]> {
      const key = principalKey(principal);
      if (!key) return [];
      const ids = await transact(
        "",
        async (run) => ({ readOnly: true, ids: await run(openProjects, key, owned) }),
        async (_tx, held) => held.ids,
      );
      return ids.map((id) => {
        if (!validateProjectId(id)) throw new Error("Invalid project");
        return id;
      });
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
