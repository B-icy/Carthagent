#!/bin/sh

node_bin=$(command -v node 2>/dev/null || true)
if [ -z "$node_bin" ]; then
  for candidate in "$HOME"/.nvm/versions/node/*/bin/node; do
    if [ -x "$candidate" ]; then
      node_bin=$candidate
    fi
  done
fi
if [ -z "$node_bin" ]; then
  for candidate in /usr/local/bin/node /opt/node/bin/node; do
    if [ -x "$candidate" ]; then
      node_bin=$candidate
      break
    fi
  done
fi

if [ -z "$node_bin" ]; then
  echo "node is required for Carthagent Voyages rewards" >&2
  exit 127
fi

script_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd) || exit 1
case ${1:-} in
  ''|/*|*/*) ;;
  *) set -- "$script_dir/$1" ;;
esac

exec "$node_bin" "$@"
