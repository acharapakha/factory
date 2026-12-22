# Docker Engine API probe

Throwaway code, never merged. Prints how a Docker Engine answers the options a locked-down sandbox needs:
inline seccomp and AppArmor, masked paths, isolated internal networks, `exec` streams and cancellation.

    node poc/engine-api/probe.ts <docker socket> <image built from images/sandbox-base>

Every object it creates carries the label `probe.engine-api=1` and is removed at the end.
`fixtures/` holds the AppArmor profile and the extra seccomp rules one sandbox image needs.
