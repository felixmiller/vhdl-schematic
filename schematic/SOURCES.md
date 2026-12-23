# Sources of vhdl-schematic.html

`yosys.wasm` contains GHDL (GPL-2.0-or-later) and ghdl-yosys-plugin
(GPL-3.0), so the program as a whole is distributed under the GPL-3.0. Its
complete corresponding source is the following, plus the patches in
`patches/`. The licence texts are in `LICENSES/`.

| Component | Source | Version | Licence |
|---|---|---|---|
| Yosys | https://github.com/YosysHQ/yosys | tag `v0.72`, commit `fef57373cb4dd79fa27f5f4d1e8e0fcbf8502026`, with `patches/yosys-v0.72-ghdl-frontend.patch`; reduced build: `-DYOSYS_WITHOUT_ABC=ON -DYOSYS_COMPONENTS=ghdl;hierarchy;proc;opt;flatten;synth;write_json;stat;tee` (no ABC) | ISC |
| ABC (Yosys submodule; only in the FPGA target module `targets/`) | https://github.com/YosysHQ/abc | commit `14559fdaa7edb46a0a5f9fd9f08ecf560e6145c1` | see `LICENSES/ABC-copyright.txt` |
| ghdl-yosys-plugin (Yosys submodule `frontends/ghdl/lib`) | https://github.com/ghdl/ghdl-yosys-plugin | commit `c21051d6e5a18b70d0ef7ce398758d7fbec5068e`, unchanged | GPL-3.0 |
| GHDL | https://github.com/ghdl/ghdl | tag `v6.1.0`, commit `4422d603f1deb10841a554525a5732323438b698`, with `patches/ghdl-v6.1.0-wasm.patch` and `patches/ghdl-v6.1.0-c-api.patch` | GPL-2.0-or-later |
| GNAT runtime (`libgnat.a`, rts-wasm-wasi-eh-exnref) | https://github.com/ovenpasta/gnat-llvm, release `v16.1.5` (GCC 16.1.0 runtime sources) | 16.1.5 | GPL-3.0 with the GCC Runtime Library Exception |
| wasi-libc, libc++, libc++abi, libunwind | https://github.com/WebAssembly/wasi-sdk, release `wasi-sdk-33` (wasi-libc `161b3195fc25`, LLVM `4434dabb6991`) | 33.0 | MIT / Apache-2.0 WITH LLVM-exception |
| browser_wasi_shim (bundled into the worker) | https://github.com/bjorn3/browser_wasi_shim, npm `@bjorn3/browser_wasi_shim` | 0.4.2 | MIT OR Apache-2.0 |
| netlistsvg (draws the schematic) | https://github.com/nturley/netlistsvg, npm `netlistsvg` (`built/netlistsvg.bundle.js`) | 1.0.2 | MIT |
| elkjs (layout engine used by netlistsvg, `lib/elk.bundled.js`) | https://github.com/kieler/elkjs, npm `elkjs` | 0.3.0 | EPL-1.0 |

The page embeds, gzip-compressed: `yosys.wasm` (stripped), a tar with GHDL's
VHDL libraries (`std`, `ieee` and their VHDL sources from `lib/ghdl` of a
GHDL 6.1.0 installation) and Yosys's top-level data files, the worker
(`worker.js` bundled with browser_wasi_shim by esbuild), netlistsvg, elkjs,
and this archive.

`build/` holds the scripts and glue that build `yosys.wasm`: `libghdl.a` for
wasm32-wasip1 (`wasi-libghdl-build.sh`), the exception handling glue between
the GNAT runtime and libc++abi (`wasi-glue/`), and the Yosys build
(`yosys-wasi-build.sh`). They run in the Docker image described by
`wasi.Dockerfile` (GNAT-LLVM 16.1.5 through Alire, wasi-sdk 33). The reduced
Yosys of this page was built with

    EXTRA_CMAKE='-DYOSYS_WITHOUT_ABC=ON -DYOSYS_COMPONENTS=ghdl;hierarchy;proc;opt;flatten;synth;write_json;stat;tee' \
      yosys-wasi-build.sh yosys-wasi-small <WASI GHDL install>

and stripped (`llvm-strip --strip-all`). The FPGA target module, loaded on
demand from `targets/`, is a second build with ABC:

    EXTRA_CMAKE='-DYOSYS_COMPONENTS=ghdl;hierarchy;proc;opt;flatten;synth;write_json;stat;tee;synth_ice40;synth_lattice;synth_gowin;synth_gatemate;synth_xilinx;write_aiger2' \
      yosys-wasi-build.sh yosys-wasi-targets <WASI GHDL install>

(`write_aiger2` because Yosys 0.72's abc9 calls `write_xaiger2` without
declaring it.)
`schematic/` holds the page itself (`page.html`, `page.js`, `worker.js`) and
`build.sh`, which assembles the single file. `LICENSES/` holds the licence
texts.
