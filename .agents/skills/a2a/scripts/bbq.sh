#!/bin/sh
set -eu
run=$(cd "$(dirname "$0")" && pwd -P)
cd "$run/project"
export HOME="$run/home" TMPDIR="$run/tmp" BBQ_NO_UPDATE_CHECK=1
export BBQ_DATA="$run/data" GRILL_DATA="$run/data"
export XDG_CONFIG_HOME="$HOME/.config" XDG_STATE_HOME="$HOME/.local/state"
export XDG_CACHE_HOME="$HOME/.cache" XDG_DATA_HOME="$HOME/.local/share"
export CODEX_HOME="$HOME/.codex" CLAUDE_CONFIG_DIR="$HOME/.claude"

# The local host hands the session to its MCP client, which calls show_interview.
if [ "$1" = show_interview ]; then
  printf '%s\n' "${2:?Expected a session ID}" > "$run/tmp/panel.$$"
  mv "$run/tmp/panel.$$" "$run/panel.session"
  exit
elif [ "$1" = serve ]; then
  # Only the scripted UI tests use the browser fallback.
  exec > "$run/panel.url"
  printf '%s\n' "$2" > "$run/panel.session"
fi
dist="$run/build/plugin/dist"
if [ -f "$dist/bbq" ]; then
  exec "$dist/bbq" "$@"
fi
exec "$run/node" "$dist/bbq.cjs" "$@"
