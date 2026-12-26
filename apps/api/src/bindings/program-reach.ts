// What a program's own login can open while the owner lets programs approve: the one project whose file says so.
import type { ActorRef, ClientPrincipal, ProjectId } from "@acharapakha/factory-contracts";
import type { openRepositories } from "@acharapakha/factory-platform-db";

type Database = Pick<ReturnType<typeof openRepositories>, "listProjects" | "resolveScope">;

/** `project` is the one with the mode on. Every other project answers a program as if the mode were off. */
export function programReach(db: Database, owner: ActorRef | undefined, project: ProjectId | undefined) {
  const resolveScope = (principal: ActorRef | ClientPrincipal, ref: string) =>
    db.resolveScope(principal, ref, ref === project ? owner : undefined);
  return {
    resolveScope,
    async listProjects(caller: ClientPrincipal): Promise<readonly ProjectId[]> {
      const own = await db.listProjects(caller);
      const reached = project !== undefined && (await resolveScope(caller, project)).ok ? [project] : [];
      return [...new Set([...own, ...reached])];
    },
  };
}
