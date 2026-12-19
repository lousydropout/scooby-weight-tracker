#!/usr/bin/env bash
# Download reports with the runner's GitHub CLI. Only this step needs actions:read.
set -euo pipefail
mkdir -p ci-reports ci-previous
gh run download "$GITHUB_RUN_ID" --dir ci-reports
gh api "repos/$GITHUB_REPOSITORY/actions/runs/$GITHUB_RUN_ID/jobs" --jq '.jobs' >ci-jobs.json || rm -f ci-jobs.json

# An older rerun must never compare against a newer commit.
previous=$(gh api "repos/$GITHUB_REPOSITORY/actions/workflows/tests.yml/runs?branch=main&event=push&status=success&per_page=100" \
  --jq "first(.workflow_runs[] | select(.run_number < $GITHUB_RUN_NUMBER) | .id)" || true)
if [[ "$previous" =~ ^[0-9]+$ ]]; then
  echo "BASELINE_URL=$GITHUB_SERVER_URL/$GITHUB_REPOSITORY/actions/runs/$previous" >>"$GITHUB_ENV"
  if ! gh run download "$previous" -n scooby-summary --dir ci-previous 2>/dev/null; then
    # Before coverage artifacts existed, only the two tools' aggregate lines were available.
    gh run view "$previous" --log | grep -E '^(web|lambdas)[[:space:]].*(All files +\|| (lines|branches): [0-9.]+%)' >ci-previous/legacy.txt || true
  fi
fi
