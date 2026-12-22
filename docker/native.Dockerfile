# Native reference build of GHDL (mcode backend), matching the handoff setup:
# Ubuntu 24.04, GNAT 13.3.
FROM ubuntu:24.04
RUN apt-get update \
 && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
      gnat-13 gcc g++ make zlib1g-dev python3 git ca-certificates \
      diffutils coreutils findutils procps time \
 && rm -rf /var/lib/apt/lists/*
