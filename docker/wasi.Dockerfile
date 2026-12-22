# GHDL inside a WASI Yosys (Yosys handoff, milestones 2 to 7): the GNAT-LLVM
# toolchain of ghdl-wasm (Alire, gnat_llvm 16.1.5, node 22.16 from emsdk)
# plus the host tools of Yosys's wasi-build CI job: cmake, bison, and flex
# 2.6.4 built from source (its include directory must hold only FlexLexer.h,
# not the host's /usr/include). wasi-sdk 33 is not in the image: it is
# mounted with the project (/work/ext/wasi-sdk).
FROM ghdl-wasm:16.1.5
USER root
RUN apt-get update \
 && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
      cmake ninja-build bison m4 \
 && rm -rf /var/lib/apt/lists/*
ARG FLEX_VER=2.6.4
# Same as Ubuntu's flex_2.6.4.orig.tar.gz.
ARG FLEX_SHA256=e87aae032bf07c26f85ac0ed3250998c37621d95f8bd748b31f15b33c45ee995
RUN curl -sSL -o /tmp/flex.tar.gz \
      https://github.com/westes/flex/releases/download/v${FLEX_VER}/flex-${FLEX_VER}.tar.gz \
 && echo "${FLEX_SHA256}  /tmp/flex.tar.gz" | sha256sum -c \
 && tar -xzf /tmp/flex.tar.gz -C /tmp \
 && cd /tmp/flex-${FLEX_VER} && ./configure --prefix=/opt/flex > /dev/null \
 && make -j2 > /dev/null && make install > /dev/null \
 && rm -rf /tmp/flex.tar.gz /tmp/flex-${FLEX_VER}
ENV PATH=/opt/flex/bin:$PATH
USER ubuntu
