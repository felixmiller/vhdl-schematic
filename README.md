# VHDL schematic in the browser: GHDL and Yosys in WebAssembly

**Try it:** <https://felixmiller.github.io/vhdl-schematic/>

A single web page that turns VHDL or Verilog into a schematic. GHDL 6.1.0
and Yosys 0.72 (with ghdl-yosys-plugin) are compiled into one WebAssembly
module and run in your browser; nothing is sent anywhere. The page is one
self-contained HTML file (6.3 MB) that also works when opened from disk.

The schematic follows TerosHDL's schematic viewer: Yosys runs
`ghdl --std=08 -fsynopsys design.vhd -e top; hierarchy -top top; proc;
write_json`, and [netlistsvg](https://github.com/nturley/netlistsvg) draws
the JSON netlist. Extra Yosys commands (`opt`, `flatten`, `synth`, ...) can be
added after `proc`.

An example menu loads typical designs (counter, multiplexer, 7-segment
decoder, ripple-carry adder, ALU, shift register, state machine,
accumulator) with a testbench each from
[`schematic/examples/`](schematic/examples/).

The testbench tab and "Simulate" run the design with GHDL's interpreter
(GHDL compiled to WebAssembly with emscripten, in its own worker). Reports
and failed assertions are marked in the editors. The waveforms appear in a
panel below the schematic; its cursor sets the values shown in the
schematic: wire colours for single bits, values on buses, taken from the
simulation for named signals and computed through the cells for the other
nets (also for gate-level, FPGA and standard cell targets). The waveforms
(FST, the format GHDL's interpreter writes) can be downloaded or opened in
[Surfer](https://surfer-project.org/). Simulator (1.5 MB) and Surfer
(4.4 MB) are loaded on first use from `docs/sim/` and `docs/surfer/`, so
they need the hosted page or a web server.

"Interactive" turns the schematic into a circuit to play with, without a
testbench: a click on an input port toggles it (buses get a small editor
for bits and values), a clock button or the key C clocks the registers,
and the wires show the values as above. It works on every target, from
the RTL schematic to FPGA primitives and standard cells: the page
simulates the drawn netlist itself, registers included (they start
unknown, X, until a reset). After a simulation it can start from the
waveform cursor.

Verilog: the language menu switches editors, examples and tools. Yosys's
own frontend (`read_verilog`, with `-sv` for its SystemVerilog subset)
makes the schematic; [Icarus Verilog](https://github.com/steveicarus/iverilog)
(ivlpp, ivl and vvp compiled with emscripten, built with the port patch of
[noslacklabs/engine-recipe](https://github.com/noslacklabs/engine-recipe),
1.1 MB loaded on first use from `docs/sim/iverilog/`) simulates the
testbench. The page adds a module that dumps all signals to a VCD file and
stops at the stop time; `$error`, `$warning`, `$info` and failed
assertions are marked in the editors with their time. Everything else
(targets, waveform panel, values on the schematic, interactive mode,
Surfer) works the same for both languages. `?lang=verilog` in the address
opens the page in Verilog.

A target selector also shows the design after synthesis:

- generic gates (`synth`);
- gate sets mapped by ABC (`abc -g`): AND/OR/NOT, AND/OR/XOR/MUX, NAND only,
  NOR only, NAND/NOR, or all 2-input gates;
- FPGA primitives of Lattice iCE40 or ECP5, Gowin, Cologne Chip GateMate
  (LUTs or LUT2 trees) or Xilinx 7-Series;
- ASIC standard cells (`dfflibmap` and `abc -liberty`): SkyWater SKY130,
  GlobalFoundries GF180MCU, IHP SG13G2, or Yosys's small CMOS example
  library (NAND, NOR, NOT, DFF).

Cells are coloured by kind (gates and LUTs, flip-flops, carry and
arithmetic, I/O and clock buffers). A click on a cell shows its details;
for LUTs, gates and standard cells also its function as KV map or truth
table. Everything except the RTL schematic and generic gates comes as a
second WebAssembly module with ABC (`docs/targets/`, 14 MB) that the page
fetches the first time such a target is chosen; it therefore needs the
hosted page or a web server, while the RTL schematic also works offline.

Needs a browser with WebAssembly exception handling in its current form
(exnref): tested with Chrome 156 and Firefox 146, Safari untested.

## What is in this repository

The page is the end of a longer port, documented step by step in
[NOTES.md](NOTES.md):

1. **GHDL as WebAssembly** (part 1): the GHDL simulator (always `--interp`)
   built with GNAT-LLVM and Emscripten, running GHDL's regression suite
   under Node.
2. **GHDL inside a WASI Yosys** (part 2): `libghdl.a` for wasm32-wasip1 and
   ghdl-yosys-plugin linked statically into Yosys, so Yosys has a built-in
   `ghdl` command without plugin loading. Includes the exception-handling
   glue needed to run Ada (GNAT runtime) and C++ (libc++abi) in one module.
3. **The schematic page** (part 3), with a reduced Yosys (no ABC, only the
   commands the page needs).

| Path | Content |
|---|---|
| `docs/index.html` | the page (served by GitHub Pages) |
| `schematic/` | page sources and `build.sh`, which assembles `docs/index.html` |
| `ghdl/`, `yosys/` | submodules: GHDL and Yosys with the changes (branches `wasm` and `ghdl-frontend`) |
| `patches/` | the same changes as patch files against GHDL `v6.1.0` and Yosys `v0.72` |
| `wasi-glue/` | exception-handling glue between the GNAT runtime and libc++abi |
| `scripts/` | build and test scripts (run inside the Docker images) |
| `docker/` | Docker images: native reference builds, GNAT-LLVM with Emscripten, WASI |
| `toolchain-check/`, `mixed-check/`, `libghdl-check/` | checks of the toolchain, of Ada and C++ in one module, of libghdl |
| `demo/` | an earlier, multi-file browser demo (iCE40 synthesis) |
| `bench/` | simulator benchmarks |

## Building

Everything builds in Docker containers. In short (details and all checks in
NOTES.md):

```
git clone --recurse-submodules <this repository>
docker build -f docker/native.Dockerfile -t ghdl-native:24.04 docker
docker build -f docker/wasm.Dockerfile -t ghdl-wasm:16.1.5 docker
docker build -f docker/wasi.Dockerfile -t ghdl-wasi:33 docker
# wasi-sdk 33 into ext/wasi-sdk (see NOTES.md for the download and checksum)
scripts/docker-run.sh ghdl-native:24.04 bash scripts/native-build.sh
scripts/docker-run.sh ghdl-wasi:33 bash scripts/wasi-libghdl-build.sh gen rts c ada lib install
EXTRA_CMAKE='-DYOSYS_WITHOUT_ABC=ON -DYOSYS_COMPONENTS=ghdl;hierarchy;proc;opt;flatten;synth;write_json;stat;tee' \
  scripts/docker-run.sh ghdl-wasi:33 bash scripts/yosys-wasi-build.sh yosys-wasi-small /work/build/wasi/install
(cd schematic/tools && npm ci)
bash schematic/build.sh        # writes docs/index.html
node schematic/test.mjs        # headless browser test
```

The toolchain is GNAT-LLVM 16.1.5 (through Alire, from
[ovenpasta/alire-index-gnat-llvm](https://github.com/ovenpasta/alire-index-gnat-llvm)),
wasi-sdk 33 and, for part 1, emsdk 5.0.2.

## Licences

The WebAssembly module contains GHDL (GPL-2.0-or-later) and
ghdl-yosys-plugin (GPL-3.0), so it is distributed under the GPL-3.0 as a
whole. The files of this repository are under the GPL-3.0 as well
([LICENSE](LICENSE)). Other parts keep their own licences: Yosys ISC, GNAT
runtime GPL-3.0 with the GCC Runtime Library Exception, wasi-libc and the
LLVM runtimes MIT and Apache-2.0 WITH LLVM-exception, browser_wasi_shim MIT
OR Apache-2.0, netlistsvg MIT, elkjs EPL-1.0 (a separate program in the page,
it only exchanges the JSON netlist with the WebAssembly module). The page
offers its full sources archive, with all licence texts, under "About".
