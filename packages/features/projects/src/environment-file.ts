import { validateProjectConfiguration } from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import { type ProjectEnvironment, projectEnvironment } from "./environment.ts";
import { mapping, readProjectYaml } from "./project-yaml.ts";

export function environmentRevision(environment: ProjectEnvironment | undefined, repoId: string, baseRef: string) {
  return digest([environment ? { ...environment } : null, repoId, baseRef]);
}

export function environmentOfInput(input: unknown, projectId: string) {
  if (!mapping(input) || input.projectId !== projectId || !validateProjectConfiguration(input.configuration)) return;
  const environment = projectEnvironment(input.environment);
  if (typeof environment === "string") return;
  const repository = input.configuration.repos[0];
  return {
    environment,
    repository,
    revision: repository && environmentRevision(environment, repository.repoId, repository.baseRef),
  };
}

/** Read the environment and build target without loading project setup or storage. */
export function environmentOfFile(text: string, projectId: string) {
  const parsed = readProjectYaml(text);
  if (!parsed.ok) return;
  return environmentOfInput(parsed.value.doc.toJSON(), projectId);
}
