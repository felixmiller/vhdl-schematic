# WASM toolchain: GNAT-LLVM 16.1.5 (via Alire) + emsdk 5.0.2.
# Everything runs as uid 1000 (user "ubuntu" in the base image), so the
# Alire and emscripten caches stay writable when the host user runs it.
FROM ubuntu:24.04
RUN apt-get update \
 && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
      ca-certificates curl git unzip xz-utils bzip2 python3 make gcc libc6-dev \
      zlib1g-dev diffutils file procps time \
 && rm -rf /var/lib/apt/lists/*

# Alire, pinned by version and hash
ARG ALR_VERSION=2.1.1
ARG ALR_SHA256=09c66bcd8c35dd4b97b72c3d9b76e44caa6964a2db35aba069f396f00f1f64c7
RUN curl -sSL -o /tmp/alr.zip \
      https://github.com/alire-project/alire/releases/download/v${ALR_VERSION}/alr-${ALR_VERSION}-bin-x86_64-linux.zip \
 && echo "${ALR_SHA256}  /tmp/alr.zip" | sha256sum -c \
 && unzip -q /tmp/alr.zip -d /opt/alr && rm /tmp/alr.zip \
 && /opt/alr/bin/alr --version
ENV PATH=/opt/alr/bin:$PATH

USER ubuntu
ENV HOME=/home/ubuntu
WORKDIR /home/ubuntu

# emsdk, pinned by tag (5.0.2 = c817c0ca4ba8)
ARG EMSDK_VERSION=5.0.2
RUN git clone -q --depth 1 --branch ${EMSDK_VERSION} https://github.com/emscripten-core/emsdk.git emsdk \
 && cd emsdk && ./emsdk install ${EMSDK_VERSION} && ./emsdk activate ${EMSDK_VERSION} \
 && rm -rf downloads/* \
 && (. ./emsdk_env.sh >/dev/null 2>&1 && emcc --version | head -1 && node --version)

# Alire indexes (community + gnat_llvm pinned to 4dcac9b), gprbuild 26.0.1,
# and gnat_llvm 16.1.5 deployed into the toolchain cache.
COPY --chown=ubuntu alire-setup.sh /home/ubuntu/alire-setup.sh
RUN ./alire-setup.sh \
 && cd /tmp && alr -n init --bin warm >/dev/null && cd warm \
 && alr -n with gnat_llvm=16.1.5 2>&1 | grep -v '#' \
 && cd / && rm -rf /tmp/warm
ENV EMSDK=/home/ubuntu/emsdk

# Fill the emscripten cache (zlib port, libc variants for wasm EH + SjLj)
# so --rm containers do not rebuild it on every link.
SHELL ["/bin/bash", "-c"]
RUN . ./emsdk/emsdk_env.sh >/dev/null 2>&1 && cd /tmp \
 && printf '#include <zlib.h>\n#include <setjmp.h>\n#include <stdio.h>\nint main(void){jmp_buf b; if(!setjmp(b)) puts(zlibVersion()); return 0;}\n' > warm.c \
 && emcc -O -g -fwasm-exceptions -sSUPPORT_LONGJMP=wasm -sUSE_ZLIB=1 -sEXIT_RUNTIME=1 \
      -sNODERAWFS=1 -sSTACK_SIZE=8MB -sALLOW_MEMORY_GROWTH=1 warm.c -o warm.js \
 && node warm.js && rm -f warm.*
COPY --chown=ubuntu entry.sh /home/ubuntu/entry.sh
ENTRYPOINT ["/home/ubuntu/entry.sh"]
CMD ["bash"]
