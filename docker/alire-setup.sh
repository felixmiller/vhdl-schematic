#!/bin/bash
# Configure Alire for the pinned GNAT-LLVM toolchain (run inside ghdl-wasm-base).
set -e
alr -n settings --global --set index.auto_update_asked true
alr -n settings --global --set index.auto_update 0
alr -n settings --global --set toolchain.assistant false
alr -n index --reset-community >/dev/null
alr -n index --add "git+https://github.com/ovenpasta/alire-index-gnat-llvm#4dcac9b96cb88718a797b2059c3229fd98e650b7" --name gnat_llvm >/dev/null
alr -n toolchain --select gprbuild=26.0.1
alr -n toolchain
