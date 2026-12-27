// What a program's own login can open while the owner lets programs approve: the one project whose file says so.
import type { ActorRef, ClientPrincipal, ProjectId } from "@acharapakha/factory-contracts";
import { isProjectActive, type openRepositories } from "@acharapakha/factory-platform-db";
import { isChat } from "./chat-login.ts";
import type { ProjectReady } from "./readiness.ts";

type Database = Pick<ReturnType<typeof openRepositories>, "listProjects" | "resolveScope">;

/** `project` is the one with the mode on. Every other project answers a program as if the mode were off. */
export function programReach(
  db: Database,
  owner: ActorRef | undefined,
  project: ProjectId | undefined,
  ready: ProjectReady,
) {
  const resolveScope = async (principal: ActorRef | ClientPrincipal, ref: string) => {
    // A chat only reads here, whether or not programs may approve.
    if (isChat(principal)) return db.resolveScope(principal, ref);
    const sponsor = ref === project && ready(project) ? owner : undefined;
    const scope = await db.resolveScope(principal, ref, sponsor);
    if (sponsor && scope.ok && "actor" in principal && principal.actor.via && !(await isProjectActive(scope.value)))
      return { ok: false, error: "not_found" } as const;
    return scope;
  };
  return {
    resolveScope,
    async listProjects(caller: ClientPrincipal): Promise<readonly ProjectId[]> {
      const own = await db.listProjects(caller);
      const reached = project !== undefined && (await resolveScope(caller, project)).ok ? [project] : [];
      return [...new Set([...own, ...reached])];
    },
  };
}
