/**
 * One structured finding from checking an external system for a human step. Carries only closed codes, bounded messages and validated identifiers; raw external responses are never stored.
 */
export interface ObservationDiagnosis {
  code: string;
  message: string;
  target?: string;
}
