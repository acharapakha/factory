#!/bin/sh
# The factory supplies the pinned starting revision. For manual runs, use the same default as compat.
if [ -n "${BASE:-}" ]; then
  base=$(git rev-parse --verify --end-of-options "$BASE^{commit}" 2>/dev/null)
else
  base=$(git merge-base HEAD origin/main 2>/dev/null)
fi
if [ -z "$base" ]; then
  printf '%s\n' 'Cannot find the starting commit for contract checks. Set BASE to the starting commit and rerun pnpm run check:changed.' >&2
  exit 1
fi

# These machines supply generated schemas outside the contracts package.
set -- packages/contracts packages/domain/work/machines/item.machine.json \
  packages/domain/work/machines/stage_traversal.machine.json packages/domain/work/machines/task.machine.json \
  packages/domain/runs/machines/run.machine.json

git diff --no-ext-diff --quiet "$base" -- "$@"
case $? in
  0)
    untracked=$(git ls-files --others --exclude-standard -- "$@") || exit 1
    [ -n "$untracked" ] || exit 0
    ;;
  1) ;;
  *) exit 1 ;;
esac

cd packages/contracts || exit 1
status=0
pnpm run check || status=$?
pnpm run compat --base "$base" --allow-missing-oasdiff || status=$?
exit "$status"
