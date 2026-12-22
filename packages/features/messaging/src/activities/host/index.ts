import type { AssemblyReceipt, LaunchContent, TurnContent, TurnExecution } from "@acharapakha/factory-contracts";
import { verifyLaunchContent, verifyTurnContent } from "@acharapakha/factory-contracts/digest";
import type { ArtifactStore } from "@acharapakha/factory-ports/artifact-store";

/**
 * Reads what control approved for a session from the project's file store. The receipt or execution names the
 * content by digest, so other content, or content of another project, is refused. Neither needs the database.
 */
export function contentReaders(files: Pick<ArtifactStore, "get">) {
  async function read(projectId: string, digest: string): Promise<unknown> {
    const found = await files.get(projectId, digest);
    if (!found.ok) throw new Error(`Session content is not readable: ${found.error.kind}`);
    try {
      return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(found.value));
    } catch {
      // The parser quotes the text it fails on.
      throw new Error("Session content is not JSON");
    }
  }
  return {
    async readLaunch(receipt: AssemblyReceipt): Promise<LaunchContent> {
      const content = verifyLaunchContent(receipt, await read(receipt.projectId, receipt.launchContentDigest));
      if (!content) throw new Error("Launch content does not match its receipt");
      return content;
    },
    async readTurn(execution: TurnExecution): Promise<TurnContent> {
      const { projectId } = execution.logicalTurn;
      const content = verifyTurnContent(execution, await read(projectId, execution.turnContentDigest));
      if (!content) throw new Error("Turn content does not match its execution");
      return content;
    },
  };
}
