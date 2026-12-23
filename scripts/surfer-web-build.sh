#!/bin/bash
# Builds Surfer's web version from ext/surfer (tag v0.7.0) into
# build/surfer-web, as Surfer's CI job pages_build does, except thin LTO
# (fat LTO needs more memory than the container gets).
# Run: MEM=3500m CPUS=4 scripts/docker-run.sh surfer-build:0.7.0 bash scripts/surfer-web-build.sh
set -euo pipefail
export HOME=/work/build/surfer-home CARGO_HOME=/work/build/surfer-home/cargo
export CARGO_TARGET_DIR=/work/build/surfer-target CARGO_BUILD_JOBS=${JOBS:-4}
export CARGO_PROFILE_RELEASE_LTO=thin
mkdir -p "$HOME"
cd /work/ext/surfer
RUSTFLAGS="--cfg=web_sys_unstable_apis" trunk build --config=surfer/Trunk.toml index.html \
  --release --public-url ./ --features accesskit --dist /work/build/surfer-web
ls -la /work/build/surfer-web

# Licence notices of Surfer's Rust dependencies, as Surfer's CI makes them
# (cargo-about with Surfer's about.hbs and about.toml).
[ -x "$CARGO_HOME/bin/cargo-about" ] || cargo install --locked cargo-about --features cli
"$CARGO_HOME/bin/cargo-about" generate about.hbs -o /work/build/surfer-web/THIRD-PARTY-LICENSES.html
ls -la /work/build/surfer-web/THIRD-PARTY-LICENSES.html
