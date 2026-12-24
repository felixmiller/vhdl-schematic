# Sources of vhdl-schematic.html

`yosys.wasm` contains GHDL (GPL-2.0-or-later) and ghdl-yosys-plugin
(GPL-3.0), so the program as a whole is distributed under the GPL-3.0. Its
complete corresponding source is the following, plus the patches in
`patches/`. The licence texts are in `LICENSES/`.

| Component | Source | Version | Licence |
|---|---|---|---|
| Yosys | https://github.com/YosysHQ/yosys | tag `v0.72`, commit `fef57373cb4dd79fa27f5f4d1e8e0fcbf8502026`, with `patches/yosys-v0.72-ghdl-frontend.patch`; reduced build: `-DYOSYS_WITHOUT_ABC=ON -DYOSYS_COMPONENTS=ghdl;hierarchy;proc;opt;flatten;synth;write_json;stat;tee` (no ABC) | ISC |
| ABC (Yosys submodule; only in the target module `targets/`) | https://github.com/YosysHQ/abc | commit `14559fdaa7edb46a0a5f9fd9f08ecf560e6145c1` | see `LICENSES/ABC-copyright.txt` |
| ghdl-yosys-plugin (Yosys submodule `frontends/ghdl/lib`) | https://github.com/ghdl/ghdl-yosys-plugin | commit `c21051d6e5a18b70d0ef7ce398758d7fbec5068e`, unchanged | GPL-3.0 |
| GHDL | https://github.com/ghdl/ghdl | tag `v6.1.0`, commit `4422d603f1deb10841a554525a5732323438b698`, with `patches/ghdl-v6.1.0-wasm.patch` and `patches/ghdl-v6.1.0-c-api.patch` | GPL-2.0-or-later |
| GNAT runtime (`libgnat.a`, rts-wasm-wasi-eh-exnref) | https://github.com/ovenpasta/gnat-llvm, release `v16.1.5` (GCC 16.1.0 runtime sources) | 16.1.5 | GPL-3.0 with the GCC Runtime Library Exception |
| wasi-libc, libc++, libc++abi, libunwind | https://github.com/WebAssembly/wasi-sdk, release `wasi-sdk-33` (wasi-libc `161b3195fc25`, LLVM `4434dabb6991`) | 33.0 | MIT / Apache-2.0 WITH LLVM-exception |
| browser_wasi_shim (bundled into the worker) | https://github.com/bjorn3/browser_wasi_shim, npm `@bjorn3/browser_wasi_shim` | 0.4.2 | MIT OR Apache-2.0 |
| netlistsvg (draws the schematic) | https://github.com/nturley/netlistsvg, npm `netlistsvg` (`built/netlistsvg.bundle.js`) | 1.0.2 | MIT |
| elkjs (layout engine used by netlistsvg, `lib/elk.bundled.js`) | https://github.com/kieler/elkjs, npm `elkjs` | 0.3.0 | EPL-1.0 |
| GHDL simulator (`sim/`, emscripten build of the same GHDL sources and patches, interpreter only) | as GHDL above | built by `build/wasm-build.sh` (stages `gen rts c ada link link_web`) in the image of `wasm.Dockerfile`: GNAT-LLVM 16.1.5 runtime `rts-wasm-emcc-eh`, emsdk 5.0.2 | GPL-2.0-or-later (GNAT runtime as above) |
| emscripten libc and its zlib port (in the simulator) | https://github.com/emscripten-core/emsdk, 5.0.2 | 5.0.2 | MIT / University of Illinois NCSA; zlib licence |
| Icarus Verilog simulator (`sim/iverilog/`: ivlpp, ivl, vvp, emscripten builds) | https://github.com/steveicarus/iverilog, master commit `1d2aa1b6fa0add7723c99d624a9df01d3dec9282` (2026-08-10), with the port patch `build/iverilog/iverilog-wasm-port.patch` (SHA-256 `7ec42204beae0926d51a6ba2a9091a2b8a35d9cec9159f3d41d0e6d6bf3a109b`) of https://github.com/noslacklabs/engine-recipe, commit `e68aceb5a65f3ab6b15419590add1c6661235728` (adapted from https://github.com/AlexMercer12138/iverilog); built by `build/iverilog-wasm-build.sh` (which runs the recipe's `build/iverilog/build-iverilog-wasm.sh`) in the image of `build/iverilog.Dockerfile`, emscripten 6.0.6; the result is byte-identical to the recipe's published hashes, see `build/iverilog/BUILD-INFO.txt` | master 2026-08-10 | GPL-2.0-or-later |
| emscripten libc (in the Verilog simulator) | https://github.com/emscripten-core/emsdk, 6.0.6 | 6.0.6 | MIT / University of Illinois NCSA |
| Surfer waveform viewer (`surfer/`) | https://gitlab.com/surfer-project/surfer, tag `v0.7.0`, commit `bd749b1f786c1c62cd67893ca71346cbe6983915`, built by `build/surfer-web-build.sh` in the image of `build/surfer.Dockerfile` (as Surfer's CI job `pages_build`, but thin LTO); `surfer/index.html` is this project's `schematic/surfer.html` | 0.7.0 | EUPL-1.2; its Rust dependencies: `surfer/THIRD-PARTY-LICENSES.html` |
| SkyWater SKY130 standard cells `sky130_fd_sc_hd`, tt 25 °C 1.80 V (in `targets/`, stripped) | https://github.com/The-OpenROAD-Project/OpenROAD-flow-scripts, `flow/platforms/sky130hd/lib/` (from https://github.com/google/skywater-pdk-libs-sky130_fd_sc_hd) | commit `a535bec8a8ea1c271d62033715aa6553ed124e4b` | Apache-2.0 |
| GlobalFoundries GF180MCU standard cells `gf180mcu_fd_sc_mcu7t5v0`, tt 25 °C 5.00 V (in `targets/`, stripped) | https://github.com/The-OpenROAD-Project/OpenROAD-flow-scripts, `flow/platforms/gf180/lib/` | commit `a535bec8a8ea1c271d62033715aa6553ed124e4b` | Apache-2.0 |
| IHP SG13G2 standard cells `sg13g2_stdcell`, typ 1.20 V 25 °C (in `targets/`, stripped) | https://github.com/IHP-GmbH/IHP-Open-PDK, `ihp-sg13g2/libs.ref/sg13g2_stdcell/lib/` | commit `e73adb4045731ddec21634146d536380057f6a26` | Apache-2.0 |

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

and stripped (`llvm-strip --strip-all`). The target module (gate sets,
FPGA and standard cell targets), loaded on demand from `targets/`, is a
second build with ABC:

    EXTRA_CMAKE='-DYOSYS_COMPONENTS=ghdl;hierarchy;proc;opt;flatten;synth;write_json;stat;tee;synth_ice40;synth_lattice;synth_gowin;synth_gatemate;synth_xilinx;write_aiger2;abc;dfflibmap;dfflegalize' \
      yosys-wasi-build.sh yosys-wasi-targets <WASI GHDL install>

(`write_aiger2` because Yosys 0.72's abc9 calls `write_xaiger2` without
declaring it.)
`schematic/` holds the page itself (`page.html`, `page.js`, `worker.js`) and
`build.sh`, which assembles the single file. `schematic/liberty/` holds the
standard cell libraries reduced to cell functions and areas (timing, power
and noise data removed, licence headers kept), `liberty.py`, which does
that and writes the page's cell table, and `update.sh`, which fetches the
originals at the commits above. `LICENSES/` holds the licence
texts.
