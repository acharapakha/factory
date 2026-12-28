/**
 * Why a change needs a closer look or its owner, by fixed rules over its commits. Without a hit no rule found a reason. The gate stores the mark with its assessment, and the approval's evidence digest covers it.
 */
export interface CriticalMark {
  hits: {
    rule: string;
    reason: string;
    /**
     * First 50 affected subjects, for example paths. They come from the change and are untrusted.
     *
     * @maxItems 50
     */
    subjects: string[];
    subjectCount: number;
  }[];
}
