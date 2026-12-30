// Runs an installed agent program on this machine: its process, its lines, its private folder and one turn of it.

export { findProgram, installed } from "./find.ts";
export {
  count,
  type Fields,
  isFields,
  parseLine,
  readLines,
  readNamed,
  readRecord,
  text,
  type Usage,
  unknown,
} from "./lines.ts";
export { faultsOf, HostProblem, isLeftBehind, OutputProblem } from "./problem.ts";
export { type Command, exitCode, launch, runBounded, runBriefly } from "./process.ts";
export {
  chatSession,
  confirmProgram,
  fileDigest,
  type Program,
  type ProgramKind,
  programReader,
  sameProgram,
  versionOf,
} from "./program.ts";
export {
  checkToken,
  checkUrls,
  createRunFolder,
  type Environment,
  FIXED,
  fixSettings,
  INHERITED,
  type Profile,
  privateFolder,
  programEnvironment,
  type RunFolder,
  removeFolder,
  SERVERS,
  type ServerName,
  type ServerUrls,
  type Settings,
} from "./settings.ts";
export {
  type Ended,
  failure,
  openTurn,
  type Reading,
  receiveToken,
  stoppable,
  type TurnHandle,
  within,
} from "./turn.ts";
