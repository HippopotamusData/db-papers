#!/usr/bin/env bash

set -euo pipefail

check_file() {
  local issues status=0
  issues=$(git diff --no-index --check -- /dev/null "$1" 2>&1) || status=$?
  # --no-index returns 1 for a clean file differing from /dev/null.
  if [[ -n "$issues" || $status -gt 1 ]]; then
    printf '%s\n' "$issues" >&2
    return 1
  fi
}

if (( $# )); then
  for path in "$@"; do check_file "$path"; done
  exit
fi

git diff --check
git diff --cached --check

failures=0
while IFS= read -r -d '' path; do
  check_file "$path" || failures=$((failures + 1))
done < <(git ls-files --others --exclude-standard -z)

if (( failures > 0 )); then
  echo "Untracked-file whitespace validation failed with $failures file(s)." >&2
  exit 1
fi

echo "Tracked, staged, and untracked diff whitespace validation passed."
