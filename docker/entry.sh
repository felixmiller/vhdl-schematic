#!/bin/bash
# Put emcc and node on PATH, then run the command.
. "$EMSDK/emsdk_env.sh" >/dev/null 2>&1
exec "$@"
