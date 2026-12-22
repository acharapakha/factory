import type { StepId } from "../kernel/ids.ts";
import type { Instant } from "../common/Instant.ts";
import type { Fence } from "../common/Fence.ts";
export interface EffectStep {
stepId: StepId
at: Instant
fence?: Fence
journalRef?: string
note?: (string | null)
result: ({
variant: "continue"
} | {
variant: "stop"
reason: string
})
}
