import type { ErrorObject } from "ajv";
export type ProbeResult =
  | { readonly variant: "absent"; readonly authoritative: boolean; readonly at: string }
  | { readonly variant: "present_matching"; readonly ref: string; readonly tags: readonly string[]; readonly journalRef?: string };
export interface Validator<T> { (data: unknown): data is T; errors?: ErrorObject[] | null }
export declare const validateProbeResult: Validator<ProbeResult>;
