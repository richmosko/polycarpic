#!/bin/sh
# Run browser tests on this machine and print the result lines, with the full output kept in temp/.
#
#   sh .claude/skills/verify/scripts/e2e_run.sh <spec file under apps/web/tests/e2e>... [-g '<title>']
#
# Each run builds the app and starts its own database, about ninety seconds before the first test. Exit code: Playwright's.
set -u
root="$(git rev-parse --show-toplevel)" || exit 2
[ "$#" -gt 0 ] || { echo "refused: name at least one spec file" >&2; exit 2; }
mkdir -p "$root/temp"
log="$root/temp/e2e-$(date -u +%Y%m%dT%H%M%SZ).log"
cd "$root/apps/web" || exit 2
pnpm run e2e --project=chromium "$@" >"$log" 2>&1
code=$?
grep -E '^ +[0-9]+ (passed|failed|flaky|skipped|did not run)|^ +✘' "$log" | cut -c1-200
echo "exit $code, full output: $log"
exit "$code"
