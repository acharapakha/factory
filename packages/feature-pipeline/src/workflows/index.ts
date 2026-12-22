// Workflow zone entry for feature-pipeline: exports WorkItemWorkflow and its pure reducer seam.

export {
  type CommandLogEntry,
  type ContractName,
  createPipelineState,
  type OperationStepResult,
  type PipelineCommand,
  type PipelineInit,
  type PipelineState,
  type PipelineStepResult,
  runOperationStep,
  type StepExecutionOutcome,
  stepPipeline,
} from "./reducer.ts";
export { WorkItemWorkflow } from "./work-item.ts";
