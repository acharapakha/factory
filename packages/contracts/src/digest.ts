// Entry "./digest": canonical JSON and the digests computed over it. Kept apart from "." so
// workflow and domain code, which may import ".", cannot reach node:crypto through it.
export {};
