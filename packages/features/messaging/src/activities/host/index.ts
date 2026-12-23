import {
  type AssemblyReceipt,
  type Digest,
  type LaunchContent,
  type TurnContent,
  type TurnExecution,
  validateSessionAssembly,
} from "@acharapakha/factory-contracts";
import { verifyLaunchContent, verifyTurnContent } from "@acharapakha/factory-contracts/digest";
import type { ArtifactStore } from "@acharapakha/factory-ports/artifact-store";

export interface LaunchBinding {
  readonly receipt: AssemblyReceipt;
  readonly content: LaunchContent;
  readonly profileId: string;
  /** The program that the approved release names. */
  readonly cliDigest: Digest;
  /** Its bytes can stay the same when it only starts another program. */
  readonly cliVersion: string | undefined;
  /** No session is assembled as a validator yet. */
  readonly validator: false;
}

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
    async readLaunch(receipt: AssemblyReceipt): Promise<LaunchBinding> {
      const { projectId, assignmentId, sessionId, runId, provider } = receipt;
      const content = verifyLaunchContent(receipt, await read(projectId, receipt.launchContentDigest));
      if (!content) throw new Error("Launch content does not match its receipt");
      // The store checks the digest of the bytes. A resumed session keeps the attempt of its first assembly.
      const assembly = await read(projectId, receipt.assemblyDigest);
      if (
        !validateSessionAssembly(assembly) ||
        assembly.projectId !== projectId ||
        assembly.assignmentId !== assignmentId ||
        assembly.sessionId !== sessionId ||
        assembly.runId !== runId ||
        assembly.provider !== provider
      )
        throw new Error("The assembly does not match its receipt");
      const { profileId, cliDigest, resolvedComponents } = assembly;
      const cliVersion = resolvedComponents.find(({ kind }) => kind === "cli")?.version;
      return { receipt, content, profileId, cliDigest, cliVersion, validator: false };
    },
    async readTurn(execution: TurnExecution): Promise<{ execution: TurnExecution; content: TurnContent }> {
      const content = verifyTurnContent(
        execution,
        await read(execution.logicalTurn.projectId, execution.turnContentDigest),
      );
      if (!content) throw new Error("Turn content does not match its execution");
      return { execution, content };
    },
  };
}
