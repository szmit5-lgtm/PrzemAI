#!/usr/bin/env bash
set -euo pipefail
root=$(git rev-parse --show-toplevel)
sha=f04909be965db59b4f163cee8812816ab4fb5014
tag=przemai-rollback:f04909be
context=$(mktemp -d)
trap 'rm -rf "$context"' EXIT
git -C "$root" archive "$sha" | tar -x -C "$context"
rm -rf "$context/frontend" "$context/.github"
docker build --platform linux/amd64 -f "$root/ops/Dockerfile.rollback" -t "$tag" "$context"
docker image inspect "$tag" --format 'revision={{index .Config.Labels "org.opencontainers.image.revision"}} image={{.Id}}'
if [[ ${1:-} ]]; then
  output=$1
  (set -o noclobber; docker save "$tag" > "$output")
  sha256sum "$output"
fi
