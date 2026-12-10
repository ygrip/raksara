#!/usr/bin/env bash
set -euo pipefail

[[ ${ENGINE_SHA:-} =~ ^[0-9a-f]{40}$ ]] || { echo 'Expected a full engine commit SHA' >&2; exit 1; }
: "${GH_TOKEN:?Configure RAKSARA_CONTENT_CI_TOKEN in the github-pages environment}"
: "${SITE_URL:?Configure SITE_URL in Raksara}"
repo=ygrip/raksara-content
workflow=instabox-site-build.yml
api_version=2026-03-10
api() { gh api -H "X-GitHub-Api-Version: $api_version" "$@"; }
run_id="$(api --method POST "repos/$repo/actions/workflows/$workflow/dispatches" \
  -f ref=main -f "inputs[engine_sha]=$ENGINE_SHA" \
  -f "inputs[site_url]=$SITE_URL" \
  -f "inputs[turnstile_key]=${PUBLIC_TURNSTILE_SITE_KEY:-}" \
  --jq '.workflow_run_id')"
[[ $run_id =~ ^[1-9][0-9]*$ ]] || { echo 'No private build run was returned' >&2; exit 1; }
echo "Private build: https://github.com/$repo/actions/runs/$run_id"

# Do not leave a stale build queued if the VM is asleep or this deploy is canceled.
remote_finished=false
cancel_pending_build() {
  if [[ $remote_finished != true ]]; then
    timeout 10s gh api --method POST -H "X-GitHub-Api-Version: $api_version" \
      "repos/$repo/actions/runs/$run_id/cancel" >/dev/null 2>&1 || true
  fi
}
trap cancel_pending_build EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

for ((poll=0; poll<120; poll++)); do
  status="$(api "repos/$repo/actions/runs/$run_id" --jq '[.status, (.conclusion // "-")] | join(" ")')"
  if [[ $status == completed\ * ]]; then remote_finished=true; fi
  if [[ $status == 'completed success' ]]; then
    mkdir -p sveltekit/build
    gh run download "$run_id" --repo "$repo" --name "raksara-site-$ENGINE_SHA" --dir sveltekit/build
    test -s sveltekit/build/index.html
    exit 0
  fi
  if [[ $status == completed\ * ]]; then
    echo "Private build did not succeed ($status); not deploying" >&2
    exit 1
  fi
  sleep 15
done
echo 'Private build did not finish. Confirm ygrip-instabox is awake and its runner is idle.' >&2
exit 1
