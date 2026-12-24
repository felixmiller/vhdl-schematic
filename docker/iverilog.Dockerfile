# Icarus Verilog for the browser: emsdk 6.0.6 (the version the noslacklabs
# recipe pins, so its published hashes can be compared) and the native tools
# Icarus's build needs (autoconf, bison, flex, gperf, a C/C++ compiler for
# build-time helpers). Runs as uid 1000 (user "ubuntu" in the base image).
FROM ubuntu:24.04
RUN apt-get update \
 && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
      ca-certificates curl git xz-utils bzip2 python3 make gcc g++ libc6-dev \
      autoconf bison flex gperf diffutils file procps time \
 && rm -rf /var/lib/apt/lists/*
USER ubuntu
ENV HOME=/home/ubuntu
WORKDIR /home/ubuntu
# emsdk, pinned by tag (emsdk 6.0.6 = 9981799f; it installs emscripten
# 6.0.6 = ce75e068, the commit the recipe names)
ARG EMSDK_VERSION=6.0.6
RUN git clone -q --depth 1 --branch ${EMSDK_VERSION} https://github.com/emscripten-core/emsdk.git emsdk \
 && cd emsdk && test "$(git rev-parse HEAD)" = 9981799f744be74ac67b1c1813ff172f63be0630 \
 && ./emsdk install ${EMSDK_VERSION} && ./emsdk activate ${EMSDK_VERSION} \
 && rm -rf downloads/* \
 && (. ./emsdk_env.sh >/dev/null 2>&1 && emcc --version | head -1 | grep -F ce75e06884093bcefb86a6b8fd56a5d62a4cc245 && node --version)
ENV EMSDK=/home/ubuntu/emsdk
