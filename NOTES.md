# GHDL to WebAssembly: working notes

Goal and plan: see the handoff (GHDL v6.1.0, always `--interp`, GNAT-LLVM 16.1.5
via Alire, `rts-wasm-emcc-eh`, emsdk 5.0.2).

## Layout

| Path | What |
|---|---|
| `ghdl/` | clone of ghdl/ghdl, branch `wasm` from `v6.1.0` (`4422d60`) |
| `docker/native.Dockerfile` | `ghdl-native:24.04`: Ubuntu 24.04, GNAT 13.3.0 |
| `docker/wasm.Dockerfile` | `ghdl-wasm:16.1.5`: Alire 2.1.1, gprbuild 26.0.1, gnat_llvm 16.1.5 (index pinned to `4dcac9b`), emsdk 5.0.2, node 22.16 |
| `scripts/docker-run.sh` | runs a command in one of the images with a memory cap (`MEM`, `CPUS`) |
| `scripts/native-build.sh` | milestone 1 build, output in `build/native/install` |
| `scripts/run-gna.sh` | runs `testsuite/gna` on a private copy in `build/runs/NAME` |
| `scripts/ghdl-interp` | the handoff's `--interp` wrapper, plus `GHDL_RUN_TIMEOUT` and `GHDL_RUN_LOG` |
| `bench/` | two benchmarks: numeric_std FSM (100k cycles), integer loop (2M iterations) |
| `toolchain-check/` | milestone 2 program and runner |
| `scripts/wasm-build.sh` | milestone 3 build in stages `gen rts c ada link`, output `build/wasm/ghdl.{js,wasm}` |
| `scripts/ghdl-node` | the wasm GHDL as `GHDL=...` for the testsuite |
| `scripts/m4-run.sh` | milestone 4: analyse and run `bench/` with one GHDL, keep the outputs |
| `ext/` | external repos, read only (gnat_llvm index, ghdl-browser) |

The laptop has little free memory and earlyoom kills VS Code first: every
build runs in a container capped with `--memory` (1.5 to 2 GB).

## Milestone 1: native reference (done 2026-12-21)

```
scripts/docker-run.sh ghdl-native:24.04 bash scripts/native-build.sh
MEM=2g CPUS=4 scripts/docker-run.sh ghdl-native:24.04 env JOBS=4 \
  bash scripts/run-gna.sh native-jit /work/build/native/install/bin/ghdl
MEM=2g CPUS=4 scripts/docker-run.sh ghdl-native:24.04 env JOBS=4 \
  REAL_GHDL=/work/build/native/install/bin/ghdl GHDL_RUN_TIMEOUT=25 \
  GHDL_RUN_LOG=/work/build/runs/interp-runs.txt \
  bash scripts/run-gna.sh native-interp /work/scripts/ghdl-interp
```

- `ghdl --version`: GHDL 6.1.0 (6.0.0.r794.g4422d603f), GNAT 13.3.0, mcode JIT.
- gna with JIT: 1178 of 1178 pass.
- gna with `--interp`: 1165 of 1178 pass. The 13 failures are exactly the
  handoff's list: issue1420 issue1530 issue1663 issue1762 issue2393 issue2862
  issue2927 issue2928 issue2942 issue3392 issue3456 issue692 perf02-long.
- 776 tests issue a run command (recorded by the wrapper), 763 of them pass.
  The handoff says 785; the other tests only mention a run in comments or skip it.
- Installed VHDL libraries: 4.0 MB.
- Benchmarks (`bench/run-native.sh`, 1 CPU, best of 3, includes elaboration):

  | | JIT | interp |
  |---|---|---|
  | fsm_tb (100k cycles) | 0.66 s | 1.28 s |
  | loop_tb (2M iterations) | 0.03 s | 1.83 s |

  These are new benchmarks, not the handoff's (its sources were not available).

## Milestone 2: toolchain check (passed 2026-12-21)

```
scripts/docker-run.sh ghdl-wasm:16.1.5 /work/toolchain-check/run.sh   # O1 O0 O2
```

All cases pass at `-O0`, `-O` (GHDL's level) and `-O2`, under node 22.16
(emsdk) and node 24.14 (host): exceptions across 11 frames with
finalization and re-raise, Constraint_Error from index, range, overflow,
division by zero and null checks, Text_IO, GNAT.OS_Lib and C stdio files
(host files through `-sNODERAWFS=1`), the trans.ads variant-record pattern
(`Info.S := Aggregate`, no miscompile seen), and the jumps.c
setjmp/longjmp round trip through Ada callbacks, also with exception
handlers, a controlled object and an Ada exception propagating out
through the setjmp frame.

### Findings that shape milestone 3

1. **ABI: convention Ada is not C-compatible on wasm32.** GNAT-LLVM adds a
   trailing static-link `i32` parameter to every convention-Ada subprogram
   (also at library level) and passes convention-Ada access-to-subprogram
   values as two words. Native targets tolerate this, wasm traps
   (`RuntimeError: unreachable`). Direct calls give a wasm-ld warning
   `function signature mismatch: NAME`; indirect calls through C function
   pointers only fail at run time.
   - `grt-main.ads`: `Run_Handler` / `Run_Through_Longjump` (Import (Ada))
     trap. Needs `pragma Convention (C, Run_Handler)`, `Import (C, ...)`,
     and convention C on the handlers passed to it (`toolchain-check`
     case `sjlj_ghdl_decl` documents the trap).
   - `simul-vhdl_simul.adb:3718`: `Conversion_Proc` (convention Ada) is passed
     as `'Address` and called through the convention-C
     `Grt.Signals.Conversion_Func_Acc`: needs `pragma Convention (C, ...)`.
   - Other callbacks given to GRT (Process_Executer, resolution functions,
     Guard_Func, PSL) are already convention C.
   - A C function imported with a different result profile (e.g. `int`
     function as an Ada procedure) also traps; wasm-ld warns about it.
2. **Missing runtime units**: `GNAT.Directory_Operations` (`g-dirope`), used
   by 5 GHDL units (ghdllocal, filesystem, ghdlprint, bug, ortho dwarf).
3. **Configurable runtime** (`Configurable_Run_Time = True`, restrictions
   No_Implicit_Dynamic_Code, No_Tasking, No_Abort_Statements,
   No_Initialize_Scalars). No 128-bit integer image (`s-imgllli`), which
   `'Image` of universal-integer values needs.
4. Under wasm EH a longjmp unwinds like an exception: `Finalize` of a
   controlled object between setjmp and longjmp runs (native skips it).
   `when others` handlers do not catch the jump.
5. `pragma Assert` raises `Ada.Assertions.Assertion_Error`
   (`System.Assertions.Assert_Failure` renames it in this runtime).

## Milestone 3: compile and link for wasm32 (done 2026-12-21)

```
MEM=2500m scripts/docker-run.sh ghdl-wasm:16.1.5 env JOBS=2 \
  /work/scripts/wasm-build.sh gen rts c ada link
```

Follows the `ghdl_mcode` rule of `Makefile.in`: `llvm-gnatmake -c` on
`ghdl_jit.adb` with GHDL's flags (`-gnat12 -g -O -gnata`, plus
`-fno-strict-aliasing`, see below), the 12 GRT/mcode C files with emcc,
then bind and link as gprbuild does for a GNAT-LLVM main (`llvm-gnatbind -x
-O=objlist`, compile `b__ghdl_jit.adb`, `emcc ... libgnat.a`). Link flags:
`-fwasm-exceptions -sSUPPORT_LONGJMP=wasm -sUSE_ZLIB=1 -sEXIT_RUNTIME=1
-sNODERAWFS=1 -sSTACK_SIZE=8MB -sALLOW_MEMORY_GROWTH=1`. Result: `ghdl.wasm`
5.5 MB, `ghdl.js` 0.2 MB.

- All 12 C files compile unchanged; `fstapi.c` needs emscripten's zlib port.
  `jumps.c` (signals), `memsegs_c.c` (mmap) and `grt-cdynload.c` compile as
  they are: emscripten provides the functions.
- Missing runtime units (all Ada units of the closure compile once they are
  added): `GNAT.Directory_Operations`, `GNAT.SHA1` (needs
  `GNAT.Secure_Hashes`, `.SHA1`, `GNAT.Byte_Swapping`), `GNAT.Heap_Sort_A`,
  and `System.Exp_Llli` / `System.Expont` (a universal-integer `**` in
  `verilog-executions.adb:2124` is evaluated in 128 bits by GCC 16).
  `wasm-build.sh rts` copies them and their dependency closure from the
  toolchain's own `rts-native` sources at build time and compiles them with
  `-gnatpg`. Nothing is copied into the GHDL tree.
- One undefined symbol, `__register_frame_info_bases` (mcode JIT frame
  registration): stub in `src/ortho/mcode/wasm_stubs.c` (new file, wasm only).
- 8 signature mismatches reported by wasm-ld (each a trap when called); fixed
  in GHDL, see the change list below.
- `-fno-strict-aliasing`: GNAT-LLVM at `-O` warned "possible aliasing problem"
  in `simul-vhdl_simul.adb` and `simul-vhdl_compile.adb`. The native GCC build
  at `-O` does not assume strict aliasing; the flag makes the wasm build match.

### GHDL changes (branch `wasm`, not committed)

All are target-independent and harmless natively (native gna after the
changes: JIT 1178/1178, interp 1165/1178 with the same 13 failures).

| File | Change | Why |
|---|---|---|
| `grt/grt-main.ads`, `grt-main.adb` | `Run_Handler` and `Ghdl_Elaborate_Wrapper` convention C, `Run_Through_Longjump` imported with convention C | called from `jumps.c` |
| `grt/grt-processes.ads` | `Simulation`, `Simulation_Cycle` convention C, `Simulation_Init` exported with convention C | handlers of `Run_Through_Longjump` |
| `simul/simul-vhdl_simul.adb` | `Conversion_Proc` convention C (separate declaration) | called through `Grt.Signals.Conversion_Func_Acc` |
| `grt/grt-stdio.ads`, new `grt-stdio.adb` | `pragma Import` only on the function forms of `fputc`, `fflush`, `fclose`; the procedure forms call them | int-returning C functions imported as procedures |
| `grt/grt-zlib.ads`, `grt-vcdz.adb` | `gzclose` is a function | same |
| `grt/grt-lib.adb`, `grt-names.adb`, `synth/synth-verilog_context.adb`, `verilog/verilog-storages.ad[sb]` | `memmove`, `memset`, `memcpy` imported as functions, result ignored | same |
| `ghdldrv/ghdlrun.adb`, new `ghdldrv/ghdlrun_config.ads` | default run mode from `Ghdlrun_Config.Default_Interp` (False); the wasm build generates a copy with True | `--interp` by default on wasm32 |
| new `ortho/mcode/wasm_stubs.c` | `__register_frame_info_bases` stub | link |
| `synth/synth-vhdl_foreign.adb` | `get_assert_count` intrinsic called through a 32-bit wrapper | the interpreter calls it with a 32-bit result, `Grt.Asserts.Ghdl_Get_Assert_Count` returns 64 bits: latent GHDL bug, a trap on wasm (gna issue3133) |
| `testsuite/gna/issue1622`, `issue539`, `ticket51` | also skipped when `--version` says "interpretation" | they need a back end that writes object files; they already skip on JIT builds |

## Milestone 4: first simulation under node (done 2026-12-21)

```
MEM=1500m scripts/docker-run.sh ghdl-native:24.04 env RUN_FLAGS=--interp \
  bash scripts/m4-run.sh native /work/build/native/install/bin/ghdl
MEM=1500m scripts/docker-run.sh ghdl-wasm:16.1.5 \
  bash scripts/m4-run.sh wasm node /work/build/wasm/ghdl.js
```

`--version`, `-a` and `--elab-run` of both benchmarks (numeric_std FSM and
integer loop) and an FST run: stdout, stderr and exit status are identical to
native `--interp`, and so is the library index (`work-obj08.cf` without time
stamps). The FST file is written (1018 bytes, native 1016).

Speed (1 CPU, node 22.16, includes elaboration and node start-up):

| | native JIT | native interp | wasm (node) |
|---|---|---|---|
| fsm_tb (100k cycles) | 0.66 s | 1.28 to 1.47 s | 2.67 s |
| loop_tb (2M iterations) | 0.03 s | 1.83 to 1.92 s | 3.13 s |
| `-a` of both files | 0.01 s | | 0.17 s |

## Milestone 5: regression under node (done 2026-12-21)

```
scripts/verify-all.sh      # native build + gna (JIT, interp), wasm build + gna
python3 scripts/compare-runs.py native-interp-patched wasm-node
```

`GHDL=scripts/ghdl-node`, 4 jobs, `GHDL_RUN_TIMEOUT=60` (native interp used 25 s).

- wasm under node: **1162 of 1178**. Native `--interp`: 1165 of 1178.
- The 3 differences are out of scope: `bug097` (VHPIDIRECT shared library;
  `dlopen` fails cleanly with "cannot load VHPIDIRECT shared library"),
  `bug0146` and `issue2005` (libghdl).
- No test passes in wasm only; all 13 native interp failures also fail.
- Before the fixes, wasm had 7 more failures: issue3133 (the get_assert_count
  signature trap) and issue1622, issue539, ticket51 (backend detection, see
  the change list).
- Sum of test times 13x native interp. Most of it is node start-up and
  compiling the 5.5 MB module on every GHDL call (0.2 to 0.35 s with 4
  parallel jobs): issue50 makes 91 calls (2 s native, 33 s wasm), issue641
  46 calls (1 s, 27 s). Tests over 25 s (passed only with the 60 s limit):
  issue317 53 s, bug17309 34 s, issue50 33 s, issue1051 27 s, issue641 27 s;
  perf02-long times out as natively.

## Open points

- Milestone 6 (browser worker, in-memory file system, FST to Surfer): not started.
- GHDL changes committed on branch `wasm` (2026-12-22, see part 2); no
  GitHub fork yet.
- `--libghdl-library-path` crashes (access check, `ghdllib.adb:47`) when GHDL
  cannot derive its install prefix from the program name, as under node.
  Pre-existing; libraries are still found through `Default_Paths`.
- Binary size: the mcode code generator is linked but unused (5.5 MB with the
  name section). A stub for the `Ortho_Jit` interface would drop it.
- Under wasm EH, `Finalize` of controlled objects runs when `longjmp`
  unwinds past them (native skips it); no test failure seen.
- Node start-up per call: worth a compile cache or a persistent process for
  CLI use; irrelevant in a browser worker.

# Part 2: GHDL inside a WASI Yosys (handoff 2, `GHDL-YOSYS-WASM-HANDOFF.md`)

Goal: one `yosys.wasm` with a built-in `ghdl` command (libghdl.a and
ghdl-yosys-plugin linked statically into Yosys, wasm32-wasip1).

The handoff's two patches (`ghdl-v6.1.0-c-api.patch`,
`yosys-v0.72-ghdl-frontend.patch`) were not available at first: I
reconstructed both from its description, then compared them with the
originals when they arrived (see "Patches").

## Layout (part 2)

| Path | What |
|---|---|
| `yosys/` | clone of YosysHQ/yosys at `v0.72` (`fef5737`), submodules initialized, plugin submodule in `frontends/ghdl/lib` |
| `ghdl-yosys-plugin/` | clone of ghdl/ghdl-yosys-plugin at `c21051d` (reading only) |
| `ext/wasi-sdk/` | wasi-sdk 33.0 (sha256 checked against the GitHub release digest) |
| `docker/yosys-native.Dockerfile` | `yosys-native:24.04`: ghdl-native + cmake, bison, flex, readline, tcl, libffi, SymbiYosys (`b21f778`) |
| `docker/wasi.Dockerfile` | `ghdl-wasi:33`: ghdl-wasm + cmake, bison, ninja, flex 2.6.4 from source in `/opt/flex` |
| `mixed-check/` | milestone 2: one module with Ada and C++ |
| `wasi-glue/` | EH and runtime glue for Ada in a C++ wasm module (used by milestones 2 and 3) |
| `scripts/wasi-run.mjs` | runs a WASI program under node (`.` preopened as root, `WASI_DIRS` added) |
| `patches/` | used patches; `original/` (from the handoff), `reconstructed/` (mine) |
| `scripts/wasi-libghdl-build.sh` | milestone 3: `libghdl.a` for WASI, install in `build/wasi/install` |
| `libghdl-check/` | milestone 3: C++ driver using `synth.h` only |
| `scripts/yosys-native-build.sh` | milestone 1: static Yosys with the GHDL frontend |
| `scripts/run-plugin-tests.sh` | plugin testsuite, one run per test directory |

Solvers for the formal tests come from the host's OSS CAD Suite
(2026-11-07: yices 2.7.0, boolector 3.2.4, z3 4.15.5), mounted read-only:
Ubuntu 24.04 has no yices and only boolector 1.5.

## Patches

The handoff's patches arrived on 2026-12-22 (`patches/original/`), after my
reconstruction from its description (`patches/reconstructed/`). Used:
**the originals, with three small changes** (`patches/*.patch`):

| Point | Original | Reconstruction | Used |
|---|---|---|---|
| exported names | `ghdl_c__` + old symbol name (`ghdl_c__netlists__utils__get_id`) | shortened (`ghdl_c__utils__get_id`) | original (mapping obvious) |
| `synth.h` | new prefix in the macros, `#define old_name ghdl_c__old_name` for the 10 others | inline C++ forwarders, 110-line diff | original (small diff) |
| `Sname_Kind`, `Param_Type` results (3 functions) | Ada enumeration | `Uns32` via `'Pos` | **reconstruction**: GNAT-LLVM returns an exported enumeration as `i8` without `zeroext` (checked in `build/enum-probe`), so the upper bits of the wasm `i32` are undefined; C++ reads an `int` |
| Yosys components | three, named after their passes: `ghdl` (links libghdl), `vhdl_rename`, backend `vhdl` | one component `ghdl` with `PROVIDES` | original (`write_vhdl` and `vhdl_rename` do not pull in libghdl) |
| Yosys feature summary | none | `with_ghdl` | added (one line) |
| plugin submodule | not in the patch | `.gitmodules` entry and gitlink | added (needed upstream) |

The reconstruction's driver output and test results were identical to the
originals' (both verified, see below), so the choice is about review size,
naming and the enumeration ABI.

`patches/ghdl-v6.1.0-c-api.patch` (apply to GHDL `v6.1.0`, independent of
`ghdl-v6.1.0-wasm.patch` with the simulator changes of part 1): package
`Libghdl_Synth_C` with 62 convention-C wrappers `ghdl_c__*`, withed by
`libghdl.ads`; `synth.h` points at them, the plugin is unchanged.
`Logic_32` is split into scalars, Boolean and enumerations are `Uns32`.

`patches/yosys-v0.72-ghdl-frontend.patch` (apply with `git apply --index` to
Yosys `v0.72`, then `git submodule update --init frontends/ghdl/lib`):
`YOSYS_GHDL_DIR`, `frontends/ghdl/CMakeLists.txt`, plugin submodule
(`c21051d`).

## Milestone 1: native reference (done 2026-12-21)

```
MEM=2500m scripts/docker-run.sh ghdl-native:24.04 bash scripts/native-build.sh
MEM=3500m CPUS=6 scripts/docker-run.sh yosys-native:24.04 env JOBS=6 bash scripts/yosys-native-build.sh
EXTRA_MOUNTS="-v /opt/oss-cad-suite/2026-11-07:/opt/oss-cad-suite:ro" MEM=2g \
  scripts/docker-run.sh yosys-native:24.04 bash -c 'export \
  PATH=/work/build/yosys-native/install/bin:$PATH:/opt/oss-cad-suite/bin \
  GHDL=/work/build/native/install/bin/ghdl YOSYS=/work/build/yosys-native/install/bin/yosys;
  bash scripts/run-plugin-tests.sh native'
... env GHDL=... YOSYS=... bash scripts/equiv-check.sh native
```

- Static Yosys 0.72 (`BUILD_SHARED_LIBS=OFF`, slang off, vendored
  `yosys-abc`), `ghdl` works without `-m`.
- The plugin references 57 GHDL symbols: 56 `ghdl_c__*` and `libghdl_init`
  (as the handoff says).
- Plugin testsuite: **89 of 89 pass**, including the 8 sby tests (326 s).
  The handoff had 81 pass, 8 not run.
- `counter.vhd` (numeric_std) read through `ghdl` is proven equivalent to the
  Verilog of `ghdl synth --out=verilog` (`equiv_simple`, `equiv_induct`,
  17 `$equiv` cells).
- Verilog top instantiating a VHDL entity (`demo/designs/top.v`, `pwm.vhd`):
  synthesized for iCE40, 122 cells.
- Compiler warnings from the plugin sources: 2 x maybe-uninitialized in its
  `Const_Log` loop (`ghdl.cc:326`, filled on the first iteration), 2 x
  multi-line comment; none from GHDL.

## Milestone 2: Ada and C++ in one module (passed 2026-12-21)

```
MEM=1500m scripts/docker-run.sh ghdl-wasm:16.1.5 bash mixed-check/build.sh O1 O0 O2
bash mixed-check/run.sh O1 O0 O2                       # host node 24.14
VARIANT=nowrap ... build.sh / run.sh                    # control: no dispatch
VARIANT=plain ... build.sh                              # control: no glue
```

Ada (GNAT-LLVM 16.1.5, `rts-wasm-wasi-eh-exnref`, `GNAT_WASM_EH=exnref`,
`--target=wasm32-wasip1`) and C++ (wasi-sdk 33, `-fwasm-exceptions -mllvm
-wasm-use-legacy-eh=false`), linked by wasi-sdk's `clang++` with
`-Wl,--fatal-warnings`. Node needs `--experimental-wasm-exnref` (24.14 and
22.16; without it: "invalid value type 'exn'").

Results, the same at `-O0`, `-O1`, `-O2`:

| Case | Result |
|---|---|
| C++ throw/catch across 5 frames with destructors, rethrow | pass |
| Ada raise handled 7 frames up, re-raise, finalization | pass |
| C++ calls exported Ada function, Ada calls C++ callback | pass |
| `Ada.Text_IO` and `printf` interleaved | pass, in order |
| all of the above repeated in one process | pass |
| Ada exception out of Ada into C++ `catch (...)`; skips `catch (std::exception &)` | pass |
| Ada exception through a C++ frame (destructor runs) back to an Ada handler | pass |
| C++ exception through an Ada frame with finalization only | pass |
| C++ exception through an Ada frame with an exception handler | **trap** (documented limit) |

### Why it needs glue: one owner for each clashing name

`libgnat.a` of the WASI runtime is made for a pure Ada program. Linked with
wasi-sdk's libc, libc++abi and libunwind it clashes on:

| Names | libgnat.a member | Other definer | Owner chosen |
|---|---|---|---|
| `__main_argc_argv` (C `main`) | `argv.o` (built from `wasi_argv.c`, starts an Ada main) | the C++ program | C++ program: `wasi-glue/argv-mixed.c` builds plain `argv.c` from the runtime's own sources, linked before libgnat.a |
| `__gxx_personality_wasm0` | `raise-gcc.o` (forwards to the GNAT personality) | libc++abi | libc++abi: `wasi-glue/raise-gcc-mixed.c` builds `raise-gcc.c` with the forwarder renamed |
| `_Unwind_CallPersonality`, `_Unwind_RaiseException`, ..., `__wasm_lpad_context` | `wasm_eh_unwind.o` (copy of libunwind's wasm layer) | libunwind | libunwind (`-lunwind` before libgnat.a) |
| `memcpy`, `memmove`, `memset`, `memcmp`, libm (`sin`, `pow`, `sqrt`, ...) | `s-mem*.o`, `s-lib*.o` | wasi-libc | wasi-libc (`-lc` before libgnat.a) |

Without `-lc` first, libgnat's byte-loop `memcpy` became the `memcpy` of the
whole program (C++ included). Rebuilt runtime objects use
`-DIN_RTS -DSTANDALONE`: with these flags `raise-gcc.c` gives exactly the
symbol table of the shipped `raise-gcc.o`, and `argv.c` that of `argv.o`
minus the WASI entry bridge.

### The personality problem

Wasm EH records no personality per function: every landing pad calls
`_Unwind_CallPersonality`, which calls `__gxx_personality_wasm0`. Only one
personality can have that name. `wasi-glue/wasm_mixed_eh.c` interposes
`_Unwind_CallPersonality` (`-Wl,--wrap=_Unwind_CallPersonality`; the rest of
the layer stays with libunwind, whatever the link order) and picks the
personality by exception class: `GNU-Ada` to `__gnat_personality_v0`,
anything else to libc++abi. Without it (control `nowrap`), every Ada handler
is skipped and the exception leaves wasm as an uncaught
`WebAssembly.Exception`.

Choosing by class is exact while exceptions stay in their own language.
GNAT's personality only compares choice addresses for its own exceptions, so
Ada exceptions crossing C++ frames are safe. libc++abi calls
`type_info::can_catch` through each catch entry for its own exceptions, so a
C++ exception reaching an Ada frame with a handler traps ("null function or
function signature mismatch" in `__gxx_personality_wasm0`). For the plugin
this is acceptable: Ada calls C++ only through `ghdl_read_cb`, which can
throw only `std::bad_alloc` (Yosys's `log_error` ends in `_Exit`).

A clean fix belongs in gnat-llvm's runtime: make its forwarder weak, give
`argv.o` no entry point when the main is not Ada, and dispatch by exception
class in its own `_Unwind_CallPersonality`.

## Milestone 3: libghdl.a for WASI (done 2026-12-21)

```
MEM=2500m CPUS=3 scripts/docker-run.sh ghdl-wasi:33 env JOBS=3 \
  bash scripts/wasi-libghdl-build.sh gen rts c ada lib install
MEM=1500m scripts/docker-run.sh yosys-native:24.04 bash libghdl-check/run.sh native
MEM=1500m scripts/docker-run.sh ghdl-wasi:33 bash libghdl-check/run.sh wasi
```

- Same GHDL flags as the native build; root unit `libghdl` (`-z`), bound with
  `gnatbind -Llibghdl_` and archived directly: 271 members, 25 MB with debug
  information. All Ada units compile; the same eight runtime units are added
  as for the emscripten build (`g-dirope`, `g-sha1` and its closure,
  `g-hesora`, `s-expllli`). One warning, as natively (unused with in
  `elab-vhdl_heap.adb`).
- C: `grt-cstdio.c`, `grt-cdynload.c` (wasi-libc's `libdl.a` has weak
  `dlopen`/`dlsym` stubs that fail), the glue (`wasm_mixed_eh.c`,
  `raise-gcc-mixed.c`, `argv-mixed.c`).
- `lib/libghdl.link`: `-Wl,--wrap=_Unwind_CallPersonality`, `-lc`,
  `-lc++abi`, `-lunwind`, the WASI `libgnat.a`, `-ldl`.
- Default library prefix `/ghdl` (VHDL libraries in `/ghdl/lib/ghdl`), else
  `GHDL_PREFIX`.
- Driver (`libghdl-check/driver.cpp`, synth.h only): `libghdl_init`,
  `ghdlsynth__init_for_ghdl_synth`, `ghdl_synth`, then walks the netlist
  (ports, widths, constants, port attributes as Pvals). Under node the output
  of all four cases is byte-identical to the native build: numeric_std
  counter, with `-gwidth=4`, wide and 4-state constants and string, integer
  and std_logic_vector attributes (exercises the split `Logic_32`), and a
  file with an error: "no module" and GHDL's message, no trap.
- Linked with `-Wl,--fatal-warnings`: no signature mismatch between the
  C++ declarations of synth.h and the Ada wrappers.

## Milestone 4: Yosys for WASI without GHDL (done 2026-12-22)

```
MEM=3500m CPUS=6 scripts/docker-run.sh ghdl-wasi:33 env JOBS=6 bash scripts/yosys-wasi-build.sh yosys-wasi
```

As the `wasi-build` CI job: wasi-sdk 33, `wasi-sdk-p1.cmake`, Release,
flex 2.6.4 from source; slang off (as in the handoff's native builds),
`-Wl,--fatal-warnings` added, no LTO. ABC is linked in (Yosys forces it on
WASI). Kept as `build/yosys-wasi-noghdl.wasm` (64.0 MiB, 49.5 MiB stripped).

Under node (`scripts/yosys-node`, Yosys's data files mapped to `/share`, where
Yosys looks for them on WASI): a Verilog counter through `synth_ice40` gives
the same `stat` and, apart from the share path in `src` attributes and the
`creator` string, the same JSON netlist as the native build (70 cells, 2.9 s
against 0.7 s natively).

## Milestone 5: Yosys for WASI with GHDL (done 2026-12-22)

```
MEM=3500m CPUS=4 scripts/docker-run.sh ghdl-wasi:33 env JOBS=4 \
  bash scripts/yosys-wasi-build.sh yosys-wasi /work/build/wasi/install
```

Same build directory reconfigured with `YOSYS_GHDL_DIR`: only the three
plugin sources and the link are new. The link line has Yosys's own
`-lunwind` before all objects, then `libghdl.a` and the lines of
`libghdl.link`; linked with `-Wl,--fatal-warnings`, no warning.

- `scripts/equiv-check.sh wasi` (YOSYS=scripts/yosys-node): `counter.vhd`
  read by the built-in `ghdl` is proven equivalent to the Verilog of native
  `ghdl synth --out=verilog`, inside yosys.wasm; the mixed Verilog/VHDL design
  gives the same `stat` and, normalized, the same JSON as natively.

Size of `build/yosys-wasi/yosys` (MiB):

| | full | stripped | stripped + gzip -9 |
|---|---|---|---|
| without GHDL | 64.0 | 49.5 | 14.8 |
| with GHDL | 79.5 | 53.3 | 15.9 |

GHDL adds 3.4 MB of code and 0.6 MB of data; most of the rest of the full
size is the name section and DWARF (GHDL is built with `-g`, as upstream).

## Milestone 7: browser demo (done 2026-12-22)

```
bash demo/build.sh             # assembles demo/site
node demo/test/test.mjs        # serves demo/site, headless Chrome 156 (Playwright cache)
```

`demo/`: a module worker runs `yosys.wasm` with browser_wasi_shim 0.4.2
(vendored, MIT OR Apache-2.0) on an in-memory file system: GHDL's VHDL
libraries from `ghdl-libs.tar` (3.9 MB) at `/ghdl/lib/ghdl`, Yosys's top-level
and iCE40 data files from `yosys-share.tar` (0.4 MB) at `/share`. One fresh
instance per job (Yosys keeps global state); the module is compiled once.
`NO_COLOR=1` for plain logs. `yosys.wasm` is stripped (53.3 MiB; same
results as unstripped).

| Job | Result | yosys run time (first / second) |
|---|---|---|
| VHDL `blink.vhd` to iCE40 JSON | 70 cells, 785 kB JSON | 1.5 s / 0.75 s |
| Verilog `top.v` with VHDL entity `pwm.vhd` to iCE40 JSON | 122 cells, 830 kB JSON (same as node and, normalized, native) | 0.54 s / 0.63 s |

Measured with the final binary on an otherwise idle laptop (an earlier run
next to a test container: 2.8 s / 1.2 s and 0.7 s / 1.0 s). The first run
includes the tier-up after the module compile. `demo/site` also
carries the licence texts (`LICENSES/`), the patches, the build scripts and
glue (`build/`), and `SOURCES.md` with the exact source versions: the binary
contains GPL code (GHDL GPL-2.0-or-later, plugin GPL-3.0), so it is GPL-3.0
as a whole. For a public deployment the sources should also be hosted next
to it, not only referenced.

## Re-verification with the final patches (2026-12-22)

After switching to the original patches (with the three changes, see
"Patches"), everything was rebuilt and checked again
(`scripts/verify-part2.sh`, plus the native builds):

- native: plugin imports 56 `ghdl_c__*` and `libghdl_init`; driver output
  unchanged; equivalence proven; mixed design 122 cells; plugin tests 89/89.
- WASI: `libghdl.a` 0 warnings, 271 members; driver output byte-identical to
  native; yosys.wasm relinked with `--fatal-warnings`; equivalence proven
  inside yosys.wasm; demo as above.

## Milestone 6: regression under node (done 2026-12-22)

```
bash scripts/verify-part2.sh native-tests wasi-tests        # with RTLIL dumps
bash scripts/verify-part2.sh wasi-pwd-link wasi-pwd-tests   # test variant
python3 scripts/compare-rtlil.py build/rtlil/native build/rtlil/wasi-pwd
```

Plugin testsuite, 89 test directories, GHDL for `ghdl -a` is the native
build (same version and library format), YOSYS through `scripts/yosys-dump`
(appends `-p "write_rtlil ..."` to every call to keep the final design).

| Yosys | pass | fail | test time |
|---|---|---|---|
| native static | 89 | 0 | 346 s |
| yosys.wasm under node (`scripts/yosys-node`) | 77 | 12 | |
| test variant `yosys-pwd.wasm`, host `/` preopened, starts in `$PWD` | **89** | 0 | 521 s |

The 12 failures of the plain binary all use paths above their directory:
the four `examples/test-*` read `../../../examples` and `../../../library`,
and the eight sby tests run Yosys in `work/src` with `../model/...`. A WASI
preview 1 program starts in `/` of its preopens (wasi-libc has no other way
to set the initial directory), so with the current directory preopened as
`/` there is no parent. YoWASP's tools have the same documented limit.
`wasi-glue/test/wasi-start-in-pwd.c` (a constructor that `chdir`s to
`$PWD`) is linked only into the test variant (`scripts/yosys-wasi-test-link.sh`,
same link command otherwise); `scripts/yosys-node` with `WASI_ROOT=1` then
preopens the host's `/` and sets `PWD`. With it all 89 pass, as natively.
If CLI use of yosys.wasm matters, honouring `$PWD` at startup on WASI would
be a small Yosys change of its own (not part of the GHDL work).

RTLIL of all 146 Yosys calls, native against the test variant:

- 117 identical (after removing the compiler name and the share path);
- 17 identical up to GHDL's names for anonymous instances (`\:N`), which
  shift by one from some point on (and with them Yosys's string table and
  output order);
- 12 (models of `formal/gates`, sby) also differ in the operand order of
  commutative cells around `formal.has_run`, and in 5 of them by one cell.

Both effects come from GHDL itself, not from the port: native `ghdl synth
--out=raw` and the part-1 emscripten GHDL (GNAT-LLVM, no Yosys, no WASI)
differ in the same way (`build/sname-check`: numbering in
`ghdl-issues/issue1314`, `has_run` on the other `and` input in
`test_abs.vhd`, same 32 instances). GHDL builds netlist instances while
evaluating operands, and Ada leaves the evaluation order to the compiler
(GCC and GNAT-LLVM choose differently). The affected models pass the same
sby proofs.

## Open points (part 2)

- Committed locally (2026-12-22), not pushed; no fork, issue or pull
  request. GHDL, branch `wasm` (from `v6.1.0`), one commit per topic:
  `695af42` convention C for subprograms called from C, `8e1d609` C
  functions imported with their result type, `d4c2c72` get_assert_count
  wrapper, `b8ea34f` default run mode from Ghdlrun_Config, `47e1dbe` mcode
  frame registration stub, `8f10686` gna tests skipped with --interp,
  `a4c330e` C API for synth.h. Yosys, branch `ghdl-frontend` (from `v0.72`):
  `b1d037f` frontends/ghdl with the plugin submodule. The plugin is
  unchanged. The patch files in `patches/` match these commits.
  Author and committer address rewritten on 2026-12-22 (also set as the
  repositories' local `user.email`).
- The three exception-handling clashes (`wasi-glue/`) belong in gnat-llvm's
  runtime: weak `__gxx_personality_wasm0` forwarder, an `argv.o` without
  entry point for non-Ada mains, personality dispatch by exception class.
  Worth reporting to its maintainer.
- C++ exceptions must not propagate into Ada frames with handlers (trap).
  Only `ghdl_read_cb` (plugin) is called from Ada; it cannot throw a Yosys
  error.
- GHDL's netlist numbering depends on the compiler's evaluation order
  (cosmetic; a deterministic order would make builds comparable).
- WASI start directory (see milestone 6).
- Size: yosys.wasm 79.5 MiB with DWARF and names, 53.3 MiB stripped,
  15.9 MiB gzipped; GHDL adds about 4 MiB stripped. The demo ships it
  stripped (`llvm-strip --strip-all`).

# Part 3: single-file VHDL schematic viewer (2026-12-22)

`docs/index.html` (6.3 MB, one file, works opened from
disk): VHDL in, schematic out, everything in the browser. Built by
`bash schematic/build.sh` (needs the reduced WASI Yosys below, the WASI
libghdl of part 2 and `npm ci` in `schematic/tools`: netlistsvg 1.0.2,
elkjs 0.3.0, esbuild).
Checked by `node schematic/test.mjs` (`BROWSER=firefox` for Firefox; the
cached Firefox 1509 needs playwright-core 1.58.2, installed as `pw-firefox`).

- Yosys script as in TerosHDL's schematic viewer (checked in its 7.0.3
  sources): `ghdl --std=08 -fsynopsys design.vhd -e TOP; hierarchy -top TOP;
  proc; [extra commands]; write_json`, drawn with netlistsvg and its digital
  skin. Without a top entity: `-e` alone and `hierarchy -auto-top`.
- Embedded as gzip + base64 in `application/octet-stream` script elements:
  stripped yosys.wasm (16.6 MB gz), worker (worker.js with browser_wasi_shim,
  esbuild), netlistsvg and elkjs (loaded from blob URLs: their text contains
  `<!--` and `<script`, which could break an inline script), a data tar (GHDL
  `std`, `ieee` and sources, Yosys's top-level data files; 0.45 MB gz), and a
  sources archive (patches, build scripts and glue, the page sources, licence
  texts, SOURCES.md; 63 kB gz) offered for download under "About".
- netlistsvg 1.0.2 needs ELK as the global `ELK` (elkjs's `elk.bundled.js`,
  as TerosHDL also loads it), wants `attributes.top` as the number 0 or 1
  (Yosys writes bit strings; converted before drawing), and its `render`
  resolves with nothing on layout errors (checked). `$scopeinfo` cells (from
  `flatten`) are left out of the drawing, not out of the JSON download.
  TerosHDL ships its own, newer netlistsvg build instead of the npm release.

With the reduced Yosys (final):

| Browser (headless, file://) | start | example counter (first / again) | full adder with 2 entities | `synth -flatten` |
|---|---|---|---|---|
| Chrome 156 | 0.4 to 0.6 s | 0.3 s / 0.06 s, drawing 0.04 to 0.12 s | 0.04 s | 0.3 s, 5 gates |
| Firefox 146 | 1.1 s | 0.2 s / 0.2 s, drawing 0.05 to 0.13 s | 0.1 s | 0.2 s, 5 gates |

With the full Yosys (first version, 24 MB file): Chrome start 1.1 to 1.9 s,
Firefox 5.6 s.

A VHDL error shows GHDL's message in the status line and the log. Safari
untested (needs wasm exnref).

## Reduced Yosys for the page (2026-12-22)

```
MEM=3500m CPUS=6 scripts/docker-run.sh ghdl-wasi:33 env JOBS=6 \
  EXTRA_CMAKE='-DYOSYS_WITHOUT_ABC=ON -DYOSYS_COMPONENTS=ghdl;hierarchy;proc;opt;flatten;synth;write_json;stat;tee' \
  bash scripts/yosys-wasi-build.sh yosys-wasi-small /work/build/wasi/install
```

Yosys 0.72's component system builds only the listed passes, what they
require and the essential set (kernel, RTLIL, `read_verilog`, `design`,
`select`, ...): 81 commands, 207 build steps instead of 2236. Without ABC,
`synth` stops at generic gates (its ABC step is compiled out), which draws
the textbook form (XOR, AND, OR) instead of ABC's NAND form.

| | stripped | gzip -9 | in the HTML (base64) |
|---|---|---|---|
| full Yosys with GHDL | 53.3 MiB | 15.9 MiB | 21.2 MiB |
| reduced Yosys with GHDL | 12.1 MiB (code 10.8, data 1.2) | 3.3 MiB | 4.4 MiB |
| reduced + `wasm-opt -Os` (Binaryen from emsdk) | 9.7 MiB | 3.05 MiB | 4.1 MiB |

GHDL is about 4 MiB of the reduced binary. For TerosHDL's script the
reduced build writes the same JSON as the full one; `synth` and a VHDL error
work. `wasm-opt -Os` gave identical results but saves only 8 % of the
gzipped size for a 16 minute step (`-Oz` was stopped after 16 minutes), so
it is not used. The page is now 6.3 MB instead of 24.0 MB: yosys.wasm
3.5 MB gzipped, elkjs 0.39 MB, VHDL libraries and Yosys data 0.45 MB,
netlistsvg 0.22 MB, sources archive 0.06 MB (all before base64).
The ABC licence is no longer listed: ABC is not in this binary.

## Published (2026-12-22)

- Repository: https://github.com/felixmiller/vhdl-schematic (this directory,
  submodules `ghdl` and `yosys` on the forks `felixmiller/ghdl` branch `wasm`
  and `felixmiller/yosys` branch `ghdl-frontend`).
- Page (GitHub Pages from `main`, `/docs`):
  https://felixmiller.github.io/vhdl-schematic/ (6.3 MB, 4.7 MB transferred
  with gzip). `PAGE=https://felixmiller.github.io/vhdl-schematic/ node
  schematic/test.mjs` passes in Chrome 156 and Firefox 146.

## Colour schemes (2026-12-23)

netlistsvg's skin (MIT) is black and white; TerosHDL colours its own copy.
`schematic/make-skins.py` writes coloured skins from netlistsvg's: in every
cell template the first body shape gets the fill of its category (inputs,
outputs, constants, gates, arithmetic, comparators, multiplexers, flip-flops,
sub-entities). The page uses tints of the Okabe-Ito palette (colour-blind
safe hues) by default and offers a "minimal" scheme (only ports, flip-flops
and sub-entities coloured) in the toolbar; switching redraws the last
netlist with the same zoom, and the choice is kept in localStorage. Three
candidates (pastel, Okabe-Ito, minimal) were compared on
`schematic/examples/accu.vhd` (accumulator with every element type). The test
(`schematic/test.mjs`) checks the colours before and after switching.

## Measured: FPGA targets in the page (2026-12-23)

Variant with ABC and `synth_ice40`, `synth_lattice` (provides `synth_ecp5`),
`synth_gowin`, `synth_gatemate`, `synth_xilinx` besides the page's commands
(relinked in the full build directory with `YOSYS_COMPONENTS`, then set back
to `everything`; kept as `build/yosys-wasi-targets.wasm`):

| Yosys with GHDL | stripped | gzip -9 | base64 in the page |
|---|---|---|---|
| reduced (page now) | 12.1 MiB | 3.3 MiB | 4.4 MiB |
| reduced + ABC + 5 targets | 45.5 MiB | 13.7 MiB | 18.3 MiB |
| full | 53.3 MiB | 15.9 MiB | 21.2 MiB |

Data files of the five targets: 0.41 MB gzipped. ABC is about 10 MiB of the
gzipped size. A single-file page with the targets would be about 20 MB.

All five flows map `schematic/examples/accu.vhd` under node (iCE40: 12
SB_LUT4, 3 SB_CARRY, 4 SB_DFFESR; ECP5: 19 LUT4, 4 TRELLIS_FF, 5 PFUMX,
3 L6MUX21; Gowin: 7 LUT3, 6 ALU, 4 DFFRE; GateMate: 6 CC_LUT3, 5 CC_LUT4,
4 CC_ADDF, 4 CC_DFF; Xilinx: 6 LUTs, 1 CARRY4, 4 FDRE).

Yosys 0.72 component bug: `abc9` (passes/techmap/abc9.cc:424) runs
`write_xaiger2`, but its component only requires `write_xaiger`; with a
reduced component list every flow using abc9 fails with "No such command:
write_xaiger2". Adding `write_aiger2` (which provides it) fixes it. Not
reported upstream yet.

## FPGA targets on demand, primitive colours (2026-12-23)

- Target selector: RTL schematic (default, `proc`), generic gates (`synth`,
  embedded Yosys without ABC), and `synth_ice40`, `synth_ecp5`,
  `synth_gowin -noiopads`, `synth_gatemate -noiopad`, `synth_xilinx -noiopad`
  (I/O buffers left out where the flow allows it). The FPGA flows run in a
  second module with ABC (`build/yosys-wasi-targets`, see "Measured: FPGA
  targets"), served as `docs/targets/yosys-targets.wasm.gz` plus
  `targets-data.tar.gz` (the five target directories of Yosys's share) and
  fetched on first use with progress; from `file://` the page explains that
  they need the hosted page or a web server. The worker keeps both modules.
- netlistsvg's browser bundle validates every module of the JSON; vendor
  flows bring library and helper modules (`$__ABC9_BARRIER` with `z` bits)
  that fail its schema. The page now gives netlistsvg only the top module
  (and shows `z` bits of the top module as `x`); the JSON download is
  complete.
- Primitive colours: `make-skins.py` takes the targets' cell libraries,
  classifies the module names (LUTs and logic cells as gates, flip-flops and
  latches, carry/adders/multipliers/DSP as arithmetic, wide multiplexers,
  input/bidirectional/clock buffers and PLLs as inputs, output buffers,
  GND/VCC as constants; memories and the rest stay "other block") and adds
  a coloured copy of the generic template per kind with the names as
  aliases. netlistsvg puts the cell type into the first child of a generic
  template and replaces its last four children (the ports), so the aliases
  sit after the label.
- OR and NOR fill: their body outline is an open path, so the fill closed it
  with a straight line on the left; the filled body now follows the concave
  back arc.
- Final test (2026-12-23, idle laptop): from disk 9 of 9, over HTTP 17 of 17,
  in Chrome 156 and Firefox 146. Accumulator example, yosys time per target
  (Chrome / Firefox): iCE40 2.4 / 3.7 s (includes the first use), ECP5
  1.3 / 6.4 s, Gowin 0.7 / 2.7 s, GateMate 0.5 / 1.9 s, Xilinx 18 / 54 s
  (synth_xilinx does far more work). Target module 14.4 MB gzipped, target
  data 0.37 MB.

## Editor (2026-12-23)

`schematic/editor.js`: CodeMirror 6 (`codemirror` 6.0.2 basic setup,
`@codemirror/legacy-modes` 6.5.5 VHDL mode, `@codemirror/lint` for marks),
bundled by esbuild as the global `VhdlEditor` (408 kB, 132 kB gzipped; the
basic setup also brings search, folding and completion). Line numbers,
VHDL highlighting, Ctrl+Enter runs. GHDL's messages for `design.vhd`
(`design.vhd:LINE:COL:error|warning|note: text`, columns counted with tabs
expanded to 8, as GHDL does) become diagnostics: underline of the word at
the position, a gutter marker, the message on hover; warnings are counted
in the status line, and a failure in the status line jumps to the first
error when clicked. Page 6.46 MB. Test: from disk 10 of 10, over HTTP
18 of 18, Chrome 156 and Firefox 146.

## Selection and LUT functions (2026-12-23)

- netlistsvg's SVG gives every cell group the id `cell_<Yosys cell name>`.
  A press on the drawing that moves less than 4 px is a click: it selects the
  cell under the pointer (red glow) and opens a details panel (type,
  parameters, connections with signal names from `netnames`; nets without a
  visible name show as "internal (n bits)"). Esc or x closes it; the
  selection survives a colour switch.
- LUTs (SB_LUT4, ECP5 LUT4, Gowin LUT1 to 4, GateMate CC_LUT1 to 4, Xilinx
  LUT1 to 6): INIT/LUT_INIT (binary string or `0x` hex) indexed with the
  inputs in pin order, first pin (I0 or A) as the lowest bit, as in Yosys's
  cells_sim.v models (checked for all five families). Inputs tied to
  constants are left out. Shown as KV map (default; up to 4 variables, Gray
  coded, low variables as columns) or truth table, switchable, choice kept
  in localStorage. LUT6_2 and CFGLUT5: see below.
- netlistsvg modifies the netlist it draws (constants become nets of its
  own), so it gets a copy; the panel uses the original. The skin's aliases,
  which netlistsvg copied into every drawn cell, are stripped from the SVG.
- Test: a real click on the RTL adder; every LUT of the five target
  netlists of the accumulator decodes (55); `y <= (a and b) or c` on iCE40
  gives the right function for all 8 input combinations, a KV map of 8 cells
  and a truth table of 8 rows. 12 of 12 from disk, 27 of 27 over HTTP,
  Chrome 156 and Firefox 146.

## GateMate LUT trees (2026-12-23)

A GateMate CPE is not a LUT4 but a tree of LUT2s (L00, L01 on the inputs,
L10 on their outputs; with the second half of the CPE a 5-input tree).
`synth_gatemate` normally maps to CC_LUT1 to 4, which the place and route
tool turns into trees itself; `-luttree` ("use LUT tree mapping for output
to nextpnr") maps to the trees directly: CC_L2T4 (INIT_L00 on {I1,I0},
INIT_L01 on {I3,I2}, INIT_L10 on {L01,L00}) and CC_L2T5 (INIT_L02 on
{I1,I0}, INIT_L03 on {I3,I2}, INIT_L11 on {L03,L02}, INIT_L20 on {L11,I4}),
first signal = lowest index bit, as in cells_sim.v.

- New target "Cologne Chip GateMate (LUT trees)": `synth_gatemate -noiopad
  -luttree`, same targets module.
- The panel computes the function of the whole tree over its inputs (KV map
  or truth table as for LUTs) and shows each LUT2 stage as a 2x2 KV map or a
  4-row truth table, with the signal names of the inputs. Unconnected tree
  inputs (empty connection in the JSON) are left out and listed as
  "unconnected".
- Test: the accumulator on the new target (7 LUT cells, all decoded);
  `(a and b) or c` gives one CC_L2T4 with I3 unconnected;
  `((a and b) xor (c or d)) and e` gives a CC_LUT2 and a CC_L2T5 fed by it.
  For both, the test evaluates all decoded cells together (internal nets
  included) against the expression for every input combination. 12 of 12
  from disk, 34 of 34 over HTTP, Chrome 156 and Firefox 146.
- The status line moved from the header to the right of the "Show
  schematic" button (Xilinx synthesis takes 15 to 50 s, and the header is
  easy to miss); while work is in progress (text ending in "…") it shows a
  spinner.

## Xilinx LUTs with two outputs (2026-12-23)

Yosys's `synth_xilinx` maps to LUT1 to LUT6 only; LUT6_2 and CFGLUT5 appear
when the VHDL instantiates them (component declaration, `generic map
(INIT => ...)`; Yosys reads the cell library as black boxes with port
directions). Both have two outputs, each reading the lowest 2^n INIT bits
with its first n inputs (cells_sim.v):

- LUT6_2: O6 = INIT[63:0] over I0 to I5, O5 = INIT[31:0] over I0 to I4.
- CFGLUT5: O6 = INIT[31:0] over I0 to I4, O5 = INIT[15:0] over I0 to I3.
  INIT is only the power-up content: with CE = 1 every CLK edge shifts CDI
  into the table (CDO = top bit). The panel says so.

The panel shows one function per connected output (KV map or truth table,
one switch for both). Test: both instantiated on the Xilinx target, all
four output functions checked for every input combination (I5 = '1' left
out as constant). Synthesis of this small design still takes 22 s in
Chrome. 12 of 12 from disk, 36 of 36 over HTTP, Chrome 156 and
Firefox 146.

## Example menu (2026-12-23)

`schematic/examples/*.vhd`, in file name order (01-counter, 02-mux4,
03-seg7, 04-ripple-adder, 05-alu, 06-shift-register, 07-fsm, 08-accu; the
accumulator was `accu.vhd`). The first line of each is a comment with the
title shown in the menu, the second a short description. assemble.py
embeds them as JSON (`<script type="application/json" id="examples-json">`,
every `<` escaped as `\u003c`); the counter, formerly a string in page.js,
is the first and the start text. Choosing an example replaces the editor
text (one transaction, so Ctrl+Z restores the previous text), clears the
top entity field and draws the schematic. The sources archive includes the
examples.

All eight synthesize as RTL and for iCE40 under node. Test: each example
chosen in the menu draws with its last entity as top (21 of 21 from disk,
45 of 45 over HTTP, Chrome 156 and Firefox 146).

## Gate sets and standard cells (2026-12-23)

Targets module rebuilt with the components `abc;dfflibmap;dfflegalize`
added (`abc` and `dfflegalize` were already pulled in by the FPGA flows;
`dfflibmap` is new). gzip size 14.40 MB.

Gate sets (`abc -g`; NOT is always added):
`synth -flatten; dfflegalize -cell $_DFF_P_ 01 -cell $_DFF_PP0_ 01
-cell $_DFF_PP1_ 01 -cell $_DFFSR_PPP_ 01 -cell $_DLATCH_P_ 01; abc -g G;
opt_clean` with G = `AND,OR`, `simple`, `NAND`, `NOR`, `cmos2`, `gates`.
dfflegalize reduces flip-flops to plain D flip-flops (with asynchronous
reset or set where the design has one), so enables and synchronous resets
appear as gates too. ALU example: 95 (AND/OR), 51 (simple), 100 (NAND),
95 (NOR), 89 (NAND/NOR), 51 cells (all 2-input gates).

Standard cells: `synth -flatten; dfflibmap -liberty L; abc -liberty L;
opt_clean; stat -liberty L` (the log ends with the chip area).

- Libraries: `schematic/liberty/`, stripped by `liberty.py strip` (keeps
  library units, cell area and dont_use, pin direction and function,
  ff/latch/statetable groups; drops timing, power, noise, templates; keeps
  the licence header and adds the source and a change note). `update.sh`
  fetches the originals at pinned commits: SKY130 hd and GF180 7-track
  from OpenROAD-flow-scripts (the PDK source repositories hold per-cell
  data, not assembled .lib files), IHP SG13G2 from IHP-Open-PDK. All
  Apache-2.0. Sizes: SKY130 12.8 MB -> 175 KB, GF180 20.2 MB -> 73 KB,
  IHP 1.7 MB -> 24 KB; together about 10 KB gzipped in the targets data.
  The CMOS example is `yosys/examples/cmos/cmos_cells.lib` (ISC).
- Checked before (full WASI Yosys under node): all eight examples mapped
  with full and stripped library give identical `stat -liberty` output
  (cells, counts, area) and the same ABC messages, for all four libraries.
- `liberty.py cells` writes `targets/stdcells.json.gz` (747 cells, 10 KB):
  library, short name, kind, area, input pins, output functions,
  three-state conditions, ff/latch groups. The page loads it with the
  targets module.
- Yosys writes no `port_directions` for cells mapped from a Liberty file
  (the cell types are not modules of the design); netlistsvg then draws
  neither ports nor wires. The page fills them in from the cell table.
- Drawing: standard cells get their short name (prefix
  `sky130_fd_sc_hd__`, `gf180mcu_fd_sc_mcu7t5v0__`, `sg13g2_` removed) and
  a coloured box by kind (register, constant, arith for full/half adders,
  mux, logic). The CMOS example's NAND, NOR, NOT and DFF match the pins of
  netlistsvg's gate and flip-flop symbols (A, B, Y; C, D, Q) and use them.
- netlistsvg's skin drew `$_ANDNOT_` (A & !B) as NAND and `$_ORNOT_`
  (A | !B) as NOR. make-skins.py removes these aliases and adds two
  symbols: AND and OR with an inversion bubble at input B. Yosys's other
  internal cells (simcells.v: flip-flop variants, AOI/OAI, MUX4 ...) are
  coloured by kind as well.
- Details panel: Liberty functions are parsed in the page (`!` and postfix
  `'`, `^`, `&` `*` or juxtaposition, `|` `+`, constants) and shown per
  output as KV map or truth table, like LUTs; Yosys's internal gates get
  the same through their simcells.v functions. Standard cells also show
  library, area and, for flip-flops and latches, clock, data, clear and
  preset in words.
- Test: the ALU example on all ten targets uses only the allowed cells,
  every cell decodes, and all decoded cells evaluated together by net bit
  give the ALU result and zero flag for all 1024 inputs. Plus: ANDNOT and
  ORNOT bubbles at input B (7-segment decoder, all 2-input gates), the
  CMOS counter on gate symbols with wires, the SKY130 counter with wires
  and an a21oi_1 cell's function and a dfxtp_1's description in the panel.
  21 of 21 from disk, 70 of 70 over HTTP, Chrome 156 and Firefox 146.

## Simulation and waveforms (2026-12-23)

Part 1's GHDL (emscripten, `--interp`) relinked for the browser:
`scripts/wasm-build.sh link_web` (same objects; `-sMODULARIZE=1
-sEXPORT_NAME=GhdlModule -sENVIRONMENT=web,worker,node -sINVOKE_RUN=0
-sFORCE_FILESYSTEM=1 -sEXPORTED_RUNTIME_METHODS=FS,callMain,ENV -O2`, no
NODERAWFS): `build/wasm/web/ghdl-web.{js,wasm}`, 4.2 MB, 1.47 MB gzipped
(`docs/sim/ghdl-sim.*.gz`). The runtime exits after main: one instance per
command from the module compiled once (`instantiateWasm`). GHDL_PREFIX via
`ENV`; the VHDL libraries are the page's (data tar of the WASI build, same
GHDL sources).

- GHDL's interpreter writes only FST: `--vcd` and `--wave` (GHW) are
  "unknown run option" with `--interp`, natively too (they belong to the
  compiled back ends). Surfer reads FST, including VHDL enumerations
  (state names of the state machine example are shown).
- `--time-resolution=auto` (an elaboration option, before the unit name):
  the coarsest resolution the design's time values allow, so the FST
  timescale is ns for the examples instead of fs. Surfer takes its display
  unit from the file on load (a `SetTimeUnit` before loading is
  overwritten).
- Page: tabs design.vhd / testbench.vhd (second CodeMirror view); the
  example menu fills both (`NN-name.tb.vhd` next to each example, all with
  asserts and `std.env.finish`). "Simulate" (or Ctrl+Enter in the
  testbench): `ghdl -a` of both files, then `ghdl --elab-run
  --time-resolution=auto TOP --fst=wave.fst --stop-time=T` with the last
  entity of the testbench; report/assert messages
  (`FILE:LINE:COL:@TIME:(report note): ...`) become editor marks; a run
  longer than 30 s terminates the worker (next run starts a new one).
  `sim-worker.js` is embedded; the emscripten glue and wasm come from
  `sim/` on first use.
- Surfer 0.7.0 web build: no release artifact (CI's pages_build artifact
  expires after an hour), so built here: `docker/surfer.Dockerfile`
  (rust:1.95, wasm32 target, trunk 0.21.14), `scripts/surfer-web-build.sh`
  on `ext/surfer` (tag v0.7.0, commit bd749b1), thin LTO instead of fat
  (memory cap 3.5 GB). 12.4 MB wasm, 4.4 MB gzipped. cargo-about writes the
  dependencies' licence notices (`THIRD-PARTY-LICENSES.html`). Licence
  EUPL-1.2.
- `docs/surfer/index.html` is `schematic/surfer.html`, not Surfer's page (no
  service worker, no visitor counter): loads `surfer_bg.wasm.gz` itself and
  takes `{type: 'load', data, keep, commands}` by postMessage, sent as
  Surfer messages `LoadFromData` (Clear, or KeepAvailable for the same
  testbench again, so signals added by hand stay) and
  `LoadCommandFromData` (`scope_add TOP`, `zoom_fit`; batch commands wait
  until the file is loaded). The message API is marked unstable by Surfer.
- Module scripts need a JavaScript MIME type: the test server now sends
  content types (GitHub Pages does).
- Test: from disk the page explains that simulation needs a web server;
  over HTTP all eight example testbenches pass (0.1 to 0.5 s), Surfer
  starts and gets the waveform, a failing assertion is counted and marked,
  an analysis error in the testbench is reported, an endless testbench is
  stopped (4 s limit in the test) and the next run works. 22 of 22 from
  disk, 82 of 82 over HTTP, Chrome 156 and Firefox 146.

## Waveform panel with values on the schematic (2026-12-23)

- `schematic/fst.js`: FST reader in JavaScript for what GHDL writes,
  following the reader in fstapi.c (GTKWave, MIT, bundled in GHDL): gzip
  wrapper (GHDL repacks on close), header, geometry, hierarchy (gzip, LZ4,
  LZ4 twice), value change blocks (frame, zlib time table, chain table of
  the dynamic alias kinds 5 and 8, per-signal data LZ4 / zlib / raw; 1-bit
  codes `xzhuwl-?`, packed or raw vectors, reals), enum tables (attribute
  "type count literals... values..."). Gzip and zlib through the browser's
  DecompressionStream, LZ4 block decoding in 30 lines. Checked against
  `fst2vcd` (GTKWave, /usr/bin) on the FST files of all eight example
  testbenches and a testbench with U/X/Z/W/L/H/-, bit, integer, real,
  enumeration, record and array signals: identical changes for every
  variable.
- GHDL's interpreter and FST: std_logic as characters (`UX01ZWLH-`),
  enumerations as the index in 8 or 32 bits with an enum table, integers
  as 32/64-bit binary, reals as doubles; scope component = entity name of
  an instance.
- `schematic/wave.js`: canvas viewer below the schematic (divider can be
  dragged). Scope tree (testbench open, instances collapsed), 1-bit traces,
  buses with values (radix auto: binary up to 8 bits, else hex; binary,
  hex, unsigned, signed), enumeration names, integers, reals; time axis in
  fitting units; click sets the cursor, drag or Shift+wheel pans,
  Ctrl+wheel and buttons zoom, ◀ ▶ and arrow keys step to the previous or
  next change (of the selected signal, else of all shown). Cursor starts at
  the end of the simulation. Surfer moved to its own tab, loaded when the
  tab is opened.
- Values on the schematic at the cursor: the FST scope whose component is
  the schematic's top entity; named nets of the top module (netnames
  without hide_name, `a.b` into sub-scopes) get the simulated value, the
  rightmost character being bit 0. Enumerations only where the net width
  is GHDL's binary encoding (`synth` re-encodes state registers one-hot:
  those stay without values rather than wrong ones). The other nets are
  computed: Yosys's word-level cells ($not, $and ... $xnor, reductions,
  logic ops, $add $sub $mul $div $mod $neg, comparisons, shifts, $mux,
  $pmux, with 0/1/x), gates, LUTs, LUT trees and standard cells through the
  functions the details panel already decodes, and the carry cells
  SB_CARRY, CARRY4, CC_ADDF. netlistsvg draws constants as cells on nets of
  its own: their values come from comparing its copy of the netlist with
  the original. Wires: 1 green (thick), 0 blue, X vermillion dashed, Z
  purple dashed (Okabe-Ito); buses black with a value label on their
  longest horizontal segment.
- When the simulation's design differs from the drawn schematic, Simulate
  draws the schematic again (with the selected target) and keeps the
  simulation's status line.
- Test (over HTTP): counter panel rows and values, all 14 nets annotated;
  for counter, ALU, state machine and 7-segment decoder on RTL, generic
  gates, NAND, iCE40, SKY130, IHP (and ALU on Xilinx), at 12 cursor
  times the output ports computed from inputs and registers through the
  cells equal the simulation (0 wrong of 60 to 84 bits per case; 100% of
  the nets known except the re-encoded state machine). 22 of 22 from disk,
  108 of 108 over HTTP, Chrome 156 and Firefox 146.

## Interactive simulation in the schematic (2026-12-24)

- "interactive" in the schematic toolbar: the page simulates the drawn
  netlist in JavaScript (no GHDL, works from disk too). A click on an
  input port toggles a 1-bit input; a bus input opens an editor (bit
  buttons MSB first, -1 / +1, a value: decimal, 0x, 0b, "0101", x"5").
  Clock inputs (input ports that reach a register's clock, also through
  BUFG / CC_BUFG / SB_GB) get a button for one cycle (to the other level
  and back; key C for the first). Values next to every port and on the
  wires as in the waveform mode. Restart: inputs 0, registers X (or the
  netlist's init value). With a simulation loaded it starts from the
  waveform cursor (inputs and named registers); moving the cursor ends
  interactive mode.
- Settling after each change: combinational values (the values engine),
  then level-sensitive register inputs (asynchronous set/reset, latches),
  then all registers whose effective clock went 0 to 1, sampled before any
  of them changes; repeated until stable (200 rounds, then "does not
  settle").
- Register models as one description (Q, D, clock, enable, synchronous /
  asynchronous reset with value and priority, set/clear per bit, async
  load, latch), from Yosys's simlib/simcells and the vendor cells_sim.v:
  $dff ... $dlatchsr, the fine-grained $_DFF_* ... $_ALDFFE_*, iCE40
  SB_DFF* (synchronous reset only with E), ECP5 TRELLIS_FF (CEMUX, LSRMUX,
  SRMODE, REGSET), Gowin DFF[N][S|R|P|C][E], GateMate CC_DFF (SR
  asynchronous), Xilinx FDRE/FDSE/FDCE/FDPE (and _1), and standard cells
  from the Liberty ff / latch groups (clocked_on, next_state, clear,
  preset, clear_preset_var1/2, enable, data_in; state IQ/IQN).
- Values engine additions (also used by the waveform mode): submodule
  instances are inlined (the RTL ripple adder and the accumulator's parity
  now get values), Gowin ALU (all ALU_MODEs), PFUMX, L6MUX21, MUX2_LUT5..8,
  MUXF7/8, CC_MX2/4, INV, buffers, GND/VCC/VLO/VHI. Gates, LUTs and
  standard cells with unknown inputs: the output is known when the table
  agrees for all values of the unknown inputs (without this, a reset made
  of gates could not clear an unknown register).
- Test: the testbench's input changes played into the interactive circuit
  (clock inputs first at each time) from power-up, all output port bits
  compared with GHDL after each time step. Probe over all 8 examples on
  all 14 targets: 0 wrong; at most 1 unknown bit (before the first reset,
  where GHDL's comparison on "UUUU" gives a 0). The state machine replays
  on all synthesis targets too (only ports are compared, the re-encoding
  does not matter). In test.mjs: counter, shift register, state machine,
  accumulator on all 14 targets, ripple adder on 4; real clicks on the
  counter (reset, clock button, key C: q = 0011) and the ALU (bus editor).

- Results: 27 of 27 from disk, 118 of 118 over HTTP, Chrome 156 and
  Firefox 146.

## Icarus Verilog as WebAssembly (2026-12-24)

- Built with the recipe of [noslacklabs/engine-recipe](https://github.com/noslacklabs/engine-recipe)
  (commit e68aceb5): Icarus Verilog upstream master 1d2aa1b6 (2026-08-10)
  plus its port patch (SHA-256 7ec42204..., adapted from the GPL fork
  AlexMercer12138/iverilog), emscripten 6.0.6 (ce75e068). The patch adds
  `--enable-wasm` and a `wasm-runtime` target; the vvp code generator is
  linked into ivl and system.vpi, v2005_math.vpi and v2009.vpi into vvp
  (and ivl), instead of loading them with dlopen. The recipe switches
  the emscripten environment to web, worker and node. Read before use:
  build changes only.
- `docker/iverilog.Dockerfile` (image iverilog-wasm:6.0.6: Ubuntu 24.04,
  autoconf 2.71, bison 3.8.2, flex 2.6.4, gperf 3.1, emsdk 6.0.6) and
  `scripts/iverilog-wasm-build.sh` (clones the recipe at the pinned commit
  into ext/engine-recipe, builds into build/iverilog-wasm):
  `MEM=3000m CPUS=4 scripts/docker-run.sh iverilog-wasm:6.0.6 bash scripts/iverilog-wasm-build.sh`,
  8.5 minutes. All six files (ivlpp, ivl, vvp as .wasm + ES module .mjs)
  are byte-identical to the hashes the recipe publishes.
- Sizes: ivlpp.wasm 0.10 MB, ivl.wasm 1.86 MB, vvp.wasm 1.19 MB; gzip -9
  0.04 / 0.63 / 0.40 MB, plus 0.05 MB for the three .mjs loaders: about
  1.1 MB to load on first use (the GHDL simulator is 1.5 MB).
- Running without the iverilog driver: ivlpp `-L` with the sources writes
  the preprocessed text to stdout; ivl `-C ivl.conf -- src.v` with the
  config the driver would write (basedir, module: system.vpi,
  v2005_math.vpi and for SystemVerilog generations v2009.vpi, the
  generation flags with the driver's defaults, warnings, out:, iwidth,
  widthcap, and vvp.conf's functor:cprop, functor:nodangle,
  flag:DLL=vvp.tgt); vvp on the result. Not built in: va_math, vhdl_sys,
  vhdl_textio (so no module: lines for them), and the FST/LXT writers:
  `$dumpfile` writes VCD only.
- Check on Node 24 (scratch harness): a counter with testbench
  ($display, $realtime, $clog2, $error, $finish) gives the same console
  output and the same VCD (apart from the date) as native Icarus 14.0
  devel from OSS CAD Suite 2026-11-07; syntax errors and $error reports are
  identical too. 0.45 s for the three programs including instantiation.
- In the page since 2026-12-24 (next section).

## Verilog in the page (2026-12-24)

- Language menu (VHDL / Verilog; remembered in localStorage, `?lang=verilog`
  in the address). Switching loads the same example in the other
  language; editor mode (CodeMirror legacy mode verilog in a Compartment),
  tab names (design.v, testbench.v), "top module", standard menu
  (SystemVerilog-2012 default, Verilog-2005), -fsynopsys hidden.
- Schematic: `read_verilog -sv design.v` (without -sv for Verilog-2005),
  then the same script as for VHDL. read_verilog is part of Yosys's
  essential set, so both Yosys modules (page and targets) have it.
- Simulation: `schematic/vsim-worker.js`, a module worker; the page sends
  the three emscripten ES module loaders (imported from blob URLs; their
  URL lookups are skipped with instantiateWasm or caught) and the wasm
  bytes. One instance per program run, as for GHDL. ivlpp -L over
  design.v, testbench.v and the page's module `vhdl_schematic_run` (in
  its own file, last): `$dumpfile("wave.vcd"); $dumpvars;` unless the
  sources call $dumpvars, and `#STOP $finish` with its own `timescale
  1ps/1ps (1fs/1fs for a stop time in fs). ivl config as the driver
  writes it plus `timescale:1ns/1ps` (default for files without
  `timescale; Icarus's own default is 1 s). vvp -n. 30 s limit per step.
- `schematic/vcd.js`: VCD reader with the result of fst.js (timescale
  exponent plus multiplier, scopes, vars with "q[3:0]" names, vectors
  extended to their width as VCD defines, aliases share a handle);
  integers shown as signed decimal, reals as numbers. The page's own
  module is removed from the scopes. The waveform cursor is rescaled
  when a new file has another time unit (it kept 235 ns as 235 ps).
- Values on the schematic: VCD has no module names, so the scope of the
  drawn top module is the one that has all its ports and most of its
  other named nets (the deeper one of equal ones, the instance rather
  than the testbench).
- Messages: Yosys "FILE:LINE: ERROR:/Warning:", Icarus "FILE:LINE:
  error:/warning:/sorry:/syntax error" and continuation lines, at run time
  "ERROR: FILE:LINE: text" + "Time: T Scope: S" (INFO, WARNING, ERROR,
  FATAL; T converted with the VCD's timescale). Verilog messages have no
  column: the mark covers the line.
- Examples: `schematic/examples/NN-name.v` with `NN-name.tb.v`, the same
  eight designs and checks as in VHDL (Verilog-2005 designs; testbenches
  use $error and $info). Checked with native Icarus 14.0 devel (-g2012 and
  -g2005) and Yosys 0.70: same results as the VHDL testbenches, no
  warnings.
- Test: language switch, all Verilog examples drawn, Yosys error marked,
  simulation from disk explains why not; over HTTP all Verilog examples
  simulate without errors with every net of the schematic known, Surfer
  shows the VCD, the interactive replay against Icarus (counter on all 14
  targets, the others on 2 to 6) has 0 wrong and 0 unknown bits, $error
  marked with its time, a compile error marked, stop time and the time
  limit work.

- Results: 40 of 40 from disk, 149 of 149 over HTTP, Chrome 156 and
  Firefox 146. Page 6.74 MB; Icarus Verilog 1.1 MB on first use.
