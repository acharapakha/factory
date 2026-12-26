// Public entry point for the board's controller and source boundary (used by tests and previews).
export type { TicketQueue } from "../queue-read.ts";
export type { ApprovalDetail, Board, Change, Critical, ItemUsage, OpenApproval, ReadProblem } from "../reads.ts";
export {
  type Asked,
  approvalKey,
  attachBrowser,
  type BoardController,
  type BoardSnapshot,
  type Clock,
  type Connection,
  createBoardController,
  itemIn,
  type QueueState,
  type TimerHandle,
  type Used,
} from "./controller.ts";
export {
  type Answer,
  type ScenarioOptions,
  type ScenarioSource,
  type ScenarioWorld,
  scenarioSource,
} from "./scenario-source.ts";
export type {
  ChangeHint,
  FactorySource,
  Problem,
  ReadFailure,
  ReadQuery,
  ReadResult,
  ReadValues,
  SignInResult,
} from "./source.ts";
