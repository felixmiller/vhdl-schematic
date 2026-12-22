# Sources of this demo

`yosys.wasm` contains GHDL (GPL-2.0-or-later) and ghdl-yosys-plugin
(GPL-3.0), so the program as a whole is distributed under the GPL-3.0. Its
complete corresponding source is the following, plus the patches in
`patches/`. The licence texts are in `LICENSES/`.

| Component | Source | Version | Licence |
|---|---|---|---|
| Yosys | https://github.com/YosysHQ/yosys | tag `v0.72`, commit `fef57373cb4dd79fa27f5f4d1e8e0fcbf8502026`, with `patches/yosys-v0.72-ghdl-frontend.patch` | ISC |
| ABC (Yosys submodule) | https://github.com/YosysHQ/abc | commit `14559fdaa7edb46a0a5f9fd9f08ecf560e6145c1` | see `LICENSES/ABC-copyright.txt` |
| ghdl-yosys-plugin (Yosys submodule `frontends/ghdl/lib`) | https://github.com/ghdl/ghdl-yosys-plugin | commit `c21051d6e5a18b70d0ef7ce398758d7fbec5068e`, unchanged | GPL-3.0 |
| GHDL | https://github.com/ghdl/ghdl | tag `v6.1.0`, commit `4422d603f1deb10841a554525a5732323438b698`, with `patches/ghdl-v6.1.0-wasm.patch` and `patches/ghdl-v6.1.0-c-api.patch` | GPL-2.0-or-later |
| GNAT runtime (`libgnat.a`, rts-wasm-wasi-eh-exnref) | https://github.com/ovenpasta/gnat-llvm, release `v16.1.5` (GCC 16.1.0 runtime sources) | 16.1.5 | GPL-3.0 with the GCC Runtime Library Exception |
| wasi-libc, libc++, libc++abi, libunwind | https://github.com/WebAssembly/wasi-sdk, release `wasi-sdk-33` (wasi-libc `161b3195fc25`, LLVM `4434dabb6991`) | 33.0 | MIT / Apache-2.0 WITH LLVM-exception |
| browser_wasi_shim (`vendor/`) | https://github.com/bjorn3/browser_wasi_shim, npm `@bjorn3/browser_wasi_shim` | 0.4.2 | MIT OR Apache-2.0 |

`ghdl-libs.tar` holds GHDL's VHDL libraries (`lib/ghdl` of a GHDL 6.1.0
installation), including their VHDL sources.

`build/` holds the scripts and glue that build it: `libghdl.a` for
wasm32-wasip1 (`wasi-libghdl-build.sh`), the exception handling glue between
the GNAT runtime and libc++abi (`wasi-glue/`), and the Yosys build
(`yosys-wasi-build.sh`). They run in the Docker image described by
`wasi.Dockerfile` (GNAT-LLVM 16.1.5 through Alire, wasi-sdk 33).
