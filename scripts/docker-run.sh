#!/bin/bash
# Run a command in a project container with a hard memory cap.
# The cap protects the host: the OOM killer then hits the container,
# not VS Code (earlyoom fires at about 1.6 GB available on this laptop).
# Usage: scripts/docker-run.sh IMAGE CMD...
# Env: MEM (default 1500m), CPUS (default 2),
#      EXTRA_MOUNTS (more docker -v arguments, e.g. "-v /opt/x:/opt/x:ro")
set -e
img="$1"; shift
root="$(cd "$(dirname "$0")/.." && pwd)"
exec docker run --rm -i \
  --memory "${MEM:-1500m}" --memory-swap "${MEM:-1500m}" --cpus "${CPUS:-2}" \
  -u "$(id -u):$(id -g)" \
  -v "$root":/work -w /work ${EXTRA_MOUNTS:-} \
  "$img" "$@"
