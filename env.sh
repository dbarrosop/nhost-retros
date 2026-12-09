#!/bin/sh
set -eu

case "$#:${1-}:${2-}" in
  1:up:|1:down:|2:down:--volumes) ;;
  *)
    printf 'Usage: %s up | down [--volumes]\n' "$0" >&2
    exit 2
    ;;
esac

repo_dir=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
cd -- "$repo_dir/backend"

case "$1" in
  up)
    exec /tmp/nhost up --run-service "$PWD/run-ai.toml" --local-subdomain 100-71-95-47 \
      --run-service-healthcheck '{"ai":["ai","healthcheck"]}'
    ;;
  down)
    exec /tmp/nhost "$@"
    ;;
esac
