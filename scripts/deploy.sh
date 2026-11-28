#!/usr/bin/env bash
# Deploys the Worker from a commit on main, labelled the way the other Workers' deployments are: the
# version's message names the commit (and the PUBLISH_MODE it runs in), and its tag is the short sha,
# so the Cloudflare dashboard shows what is running. .github/workflows/deploy.yml runs it on every
# push to main.
#
#   NODE_SHIMS_MODE=local scripts/deploy.sh [--full] [<wrangler args>]
#
# By default it uploads a version and deploys it to 100% (`wrangler versions upload` and `versions
# deploy`). That needs only Workers edit rights on this Worker, which is what CI's token has. It does
# not apply the cron, the Workflow registration, Durable Object migrations, workers.dev, preview URLs
# or routes; scripts/check-deploy-config.ts refuses a commit that changes them since the live one.
#
# --full runs `wrangler deploy`, which applies all of wrangler.jsonc. It re-registers the Workflow on
# every run, which needs account-wide Workers Scripts Write: an operator runs it with that token, for
# a commit that changes one of those settings.
#
# Refuses uncommitted changes and a commit that is not on origin/main, so the label always names a
# commit anyone can check out. Extra arguments go to wrangler (e.g. --profile centrifuge-prod).

set -euo pipefail

cd "$(dirname "$0")/.."

full=false
if [ "${1:-}" = "--full" ]; then
  full=true
  shift
fi

git fetch -q origin main
if [ -n "$(git status --porcelain)" ]; then
  echo "error: the working tree has changes; deploy a commit on main" >&2
  exit 1
fi
if ! git merge-base --is-ancestor HEAD origin/main; then
  echo "error: $(git rev-parse --short HEAD) is not on origin/main; deploy a commit on main" >&2
  exit 1
fi

sha=$(git rev-parse --short=7 HEAD)
mode=$(grep -oE '"PUBLISH_MODE": *"[^"]*"' wrangler.jsonc | sed -E 's/.*"([^"]*)"$/\1/')
message="Deployed commit: $sha (PUBLISH_MODE $mode)"

# In GitHub Actions, the deploy workflow's job summary names them
output() {
  if [ -n "${GITHUB_OUTPUT:-}" ]; then
    printf '%s=%s\n' "$1" "$2" >>"$GITHUB_OUTPUT"
  fi
}
output sha "$sha"
output mode "$mode"

if [ "$full" = true ]; then
  echo ">>> Deploying $sha with PUBLISH_MODE $mode: full deploy" >&2
  exec pnpm exec wrangler deploy --message "$message" --tag "$sha" "$@"
fi

# The workflow runs the check as a step of its own
if [ -z "${GITHUB_ACTIONS:-}" ]; then
  node scripts/check-deploy-config.ts "$@"
fi

# wrangler appends one JSON line per command; the upload's line holds the version ID
if [ -z "${WRANGLER_OUTPUT_FILE_PATH:-}" ]; then
  WRANGLER_OUTPUT_FILE_PATH=$(mktemp)
  trap 'rm -f "$WRANGLER_OUTPUT_FILE_PATH"' EXIT
  export WRANGLER_OUTPUT_FILE_PATH
fi

echo ">>> Uploading $sha with PUBLISH_MODE $mode" >&2
pnpm exec wrangler versions upload --message "$message" --tag "$sha" "$@"
version=$(jq -rs 'map(select(.type == "version-upload")) | last | .version_id // empty' "$WRANGLER_OUTPUT_FILE_PATH")
if [ -z "$version" ]; then
  echo "error: wrangler reported no version ID for the upload" >&2
  exit 1
fi
output version "$version"

echo ">>> Deploying version $version to 100%" >&2
pnpm exec wrangler versions deploy "$version@100%" --yes --message "$message" "$@"
