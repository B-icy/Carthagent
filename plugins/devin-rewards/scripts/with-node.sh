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

exec "$node_bin" "$@"
