# Native reference for GHDL inside Yosys (Yosys handoff, milestone 1):
# ghdl-native (Ubuntu 24.04, GNAT 13.3) plus what a static Yosys 0.72 build
# and the ghdl-yosys-plugin testsuite need, including SymbiYosys. The
# solvers its .sby files use (z3, boolector, yices) are not all in Ubuntu
# 24.04 (no yices, boolector 1.5): they come from the host's OSS CAD Suite,
# mounted read-only (EXTRA_MOUNTS in scripts/docker-run.sh).
FROM ghdl-native:24.04
RUN apt-get update \
 && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
      cmake ninja-build bison flex pkg-config \
      libreadline-dev libedit-dev tcl-dev libffi-dev zlib1g-dev \
      python3-click \
 && rm -rf /var/lib/apt/lists/*
# SymbiYosys has no release tags after yosys-0.47; pin a main commit.
ARG SBY_COMMIT=b21f778333efc1e7c33fe22b56d43f87e4f759d4
RUN git clone https://github.com/YosysHQ/sby.git /tmp/sby \
 && git -C /tmp/sby checkout -q ${SBY_COMMIT} \
 && make -C /tmp/sby install PREFIX=/usr/local \
 && rm -rf /tmp/sby
# Node for running the WASI yosys.wasm in the same environment (milestone 6).
ARG NODE_VER=24.14.0
ARG NODE_SHA256=41cd79bb7877c81605a9e68ec4c91547774f46a40c67a17e34d7179ef11729df
RUN apt-get update \
 && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends curl xz-utils \
 && rm -rf /var/lib/apt/lists/* \
 && curl -sSL -o /tmp/node.tar.xz https://nodejs.org/dist/v${NODE_VER}/node-v${NODE_VER}-linux-x64.tar.xz \
 && echo "${NODE_SHA256}  /tmp/node.tar.xz" | sha256sum -c \
 && tar -xJf /tmp/node.tar.xz -C /opt && rm /tmp/node.tar.xz \
 && ln -s /opt/node-v${NODE_VER}-linux-x64/bin/node /usr/local/bin/node
