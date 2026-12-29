export { type EngineRun, runEngine } from "./engine.ts";
export {
  ENCODINGS,
  type Encoding,
  EXACT_DECODE_DEPTH,
  EXACT_LIMITS,
  type ExactError,
  type ExactFinding,
  type ExactLimits,
  MIN_VALUE_BYTES,
  scanExact,
} from "./exact.ts";
export { GITLEAKS, type GitleaksPin, type GitleaksTarget, gitleaksTarget } from "./pin.ts";
export { FACTORY_RULE_IDS } from "./rules.ts";
export {
  DEFAULT_LIMITS,
  exceedsDecodeDepth,
  type Finding,
  LIMIT_CEILINGS,
  openScanner,
  type ScanError,
  type ScanLimits,
  type Scanner,
  type ScannerOptions,
  type TrustedScanner,
} from "./scanner.ts";
