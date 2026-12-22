#!/bin/bash
# Yosys handoff, milestone 3: libghdl.a for wasm32-wasip1 (GNAT-LLVM 16.1.5,
# rts-wasm-wasi-eh-exnref, exnref EH), to be linked into a C++ program built
# with wasi-sdk 33. Runs inside ghdl-wasi:33.
# Usage: wasi-libghdl-build.sh [gen] [rts] [c] [ada] [lib] [install]
# Output in build/wasi (objects, logs) and build/wasi/install.
set -u
S=/work/ghdl
B=/work/build/wasi
NATIVE=/work/build/native
SDK=${WASI_SDK:-/work/ext/wasi-sdk/wasi-sdk-33.0-x86_64-linux}
GLUE=/work/wasi-glue
P=$(ls -d ~/.local/share/alire/toolchains/gnat_llvm_16.1.5_*)
RTS=$P/lib/gnat-llvm/wasm32/rts-wasm-wasi-eh-exnref
export PATH=$P/bin:$PATH GNAT_WASM_EH=exnref
mkdir -p $B/gen $B/obj $B/logs
cd $B/obj

TGT=--target=wasm32-wasip1
EH="-fwasm-exceptions -mllvm -wasm-use-legacy-eh=false"
OPT=${OPT:--O}
# GHDL's flags (Makefile: OPT_FLAGS, ADA_FLAGS, WARN_ADAFLAGS); see
# wasm-build.sh for -fno-strict-aliasing.
GNATFLAGS="-gnat12 -gnaty3befhkmr -g -gnatwa -gnatwC -gnatf $OPT -gnata -gnatw.A -fno-strict-aliasing"
# LIBGHDL_INCFLAGS of Makefile.in.
INC="-aI$B/gen -aI$B/rts-extra -aI$S/src -aI$S/src/vhdl -aI$S/src/verilog
 -aI$S/src/synth -aI$S/src/grt -aI$S/src/psl -aI$S/src/vhdl/translate
 -aI$S/src/synth -aI$S/src/vhdl/libghdl -aI$S/src/ghdldrv"
# LIBGHDL_GRT_OBJS of Makefile.in.
C_SRCS="grt/grt-cstdio.c grt/grt-cdynload.c"
# Ada runtime pieces rebuilt for a C++ program (see wasi-glue/*.c).
GLUE_RTS="raise-gcc-mixed argv-mixed"
# Default prefix of the VHDL libraries in the WASI file system
# (GHDL_PREFIX overrides it with the lib/ghdl directory).
WASI_PREFIX=${WASI_PREFIX:-/ghdl}

stage_gen() {
  for f in version.ads ghdlsynth_maybe.ads grt-readline.ads \
           grt-backtraces-impl.ads elf_arch.ads ortho_code-x86-flags.ads; do
    cp $NATIVE/obj/$f $B/gen/
  done
  sed "s#\"/work/build/native/install\"#\"$WASI_PREFIX\"#" \
    $NATIVE/obj/default_paths.ads > $B/gen/default_paths.ads
  grep -q "\"$WASI_PREFIX\"" $B/gen/default_paths.ads || echo "  gen: prefix not set"
  echo "gen: $(ls $B/gen | wc -l) specs"
}

# Runtime units GHDL needs that the WASI runtime lacks: taken at build time
# from the toolchain's full native runtime (same GCC 16.1 sources).
NATIVE_RTS=$P/lib/gnat-llvm/x86_64-pc-linux-gnu/rts-native/adainclude
RTS_EXTRA=${RTS_EXTRA:-"g-dirope g-sha1 g-hesora s-expllli"}

stage_rts() {
  mkdir -p $B/rts-extra
  local todo="$RTS_EXTRA" u f n w
  while [ -n "$todo" ]; do
    local next=""
    for u in $todo; do
      [ -f $B/rts-extra/$u.ads ] && continue
      n=0
      for ext in ads adb; do
        [ -f $NATIVE_RTS/$u.$ext ] && cp $NATIVE_RTS/$u.$ext $B/rts-extra/ && n=$((n+1))
      done
      [ $n = 0 ] && { echo "  rts: $u not in rts-native"; continue; }
      for w in $( (sed -nE 's/^\s*(private\s+|limited\s+)*with\s+([^;]+);.*/\2/Ip' \
                     $B/rts-extra/$u.ad? | tr ',' '\n' | tr -d ' ' ) | tr 'A-Z.' 'a-z-' |
                   grep -E '^(ada|system|gnat|interfaces)(-|$)|^[asgi]-' |
                   while read -r x; do
                     x=$(echo "$x" | sed 's/^a-/ada-/; s/^s-/system-/; s/^g-/gnat-/; s/^i-/interfaces-/')
                     while [ -n "$x" ]; do echo "$x"; case $x in *-*) x=${x%-*};; *) x=;; esac; done
                   done | sort -u); do
        f=$(llvm-gnatkr $w 8)
        [ -f $RTS/adainclude/$f.ads ] || [ -f $B/rts-extra/$f.ads ] || next="$next $f"
      done
    done
    todo=$(echo $next | tr ' ' '\n' | sort -u | tr '\n' ' ' | sed 's/ $//')
  done
  echo "rts: $(ls $B/rts-extra | sed 's/\..*//' | sort -u | tr '\n' ' ')"
  : > $B/logs/rts.log
  for u in $(ls $B/rts-extra | sed 's/\..*//' | sort -u); do
    f=$B/rts-extra/$u.adb; [ -f $f ] || f=$B/rts-extra/$u.ads
    llvm-gcc -c -gnatpg $TGT -g $OPT --RTS=$RTS -I$B/rts-extra \
      $f -o $B/obj/$u.o >> $B/logs/rts.log 2>&1 || echo "  rts: $u FAILED to compile"
  done
  # Runtime C files rebuilt without the parts that clash with a C++ main
  # and libc++abi, compiled as the runtime itself is (-DIN_RTS -DSTANDALONE).
  for g in $GLUE_RTS; do
    $SDK/bin/clang $TGT $EH -g $OPT -DIN_RTS -DSTANDALONE -I$RTS/adainclude \
      -c $GLUE/$g.c -o $B/obj/$g.o >> $B/logs/rts.log 2>&1 || echo "  rts: $g FAILED"
  done
  echo "rts: done (logs/rts.log)"
}

stage_c() {
  local ok=0 bad=0 f
  : > $B/logs/c.log
  for f in $C_SRCS $GLUE/wasm_mixed_eh.c; do
    case $f in /*) src=$f ;; *) src=$S/src/$f ;; esac
    if $SDK/bin/clang $TGT $EH -g $OPT -Wall -c $src -o $(basename ${f%.c}).o >> $B/logs/c.log 2>&1; then
      ok=$((ok+1))
    else
      bad=$((bad+1)); echo "  C FAILED: $f"
    fi
  done
  echo "c: $ok compiled, $bad failed (logs/c.log)"
}

stage_ada() {
  # -z: no main subprogram (as in Makefile.in); -k: show every missing unit.
  llvm-gnatmake -c -k -z -j${JOBS:-2} --RTS=$RTS $INC libghdl \
    -cargs $TGT $GNATFLAGS > $B/logs/ada.log 2>&1
  echo "ada: exit $?, $(ls *.o | wc -l) objects (logs/ada.log)"
  grep -oE 'file "[^"]+" not found' $B/logs/ada.log | sort | uniq -c | sort -rn \
    > $B/logs/missing-units.txt
  echo "missing runtime files: $(wc -l < $B/logs/missing-units.txt)"
  grep -c "warning" $B/logs/ada.log | sed 's/^/warnings: /'
}

stage_lib() {
  # Bind as the libghdl rule of Makefile.in does (-Llibghdl_ gives
  # libghdl_init and libghdl_final), but archive the objects directly
  # instead of linking a shared library first.
  rm -f libghdl.a
  llvm-gnatbind -Llibghdl_ -x --RTS=$RTS -o b__libghdl.adb -O=objlist.txt \
    libghdl.ali > $B/logs/lib.log 2>&1 &&
  llvm-gcc -c -x ada -gnatA --RTS=$RTS -gnatWb -gnatiw -gnatws $TGT -g $OPT \
    b__libghdl.adb -o b__libghdl.o >> $B/logs/lib.log 2>&1 &&
  $SDK/bin/llvm-ar rcs libghdl.a b__libghdl.o $(grep -v '^-' objlist.txt) \
    $(for f in $C_SRCS; do echo $(basename ${f%.c}).o; done) \
    wasm_mixed_eh.o $(for g in $GLUE_RTS; do echo $g.o; done) >> $B/logs/lib.log 2>&1
  echo "lib: exit $?, $($SDK/bin/llvm-ar t libghdl.a | wc -l) members, $(du -h libghdl.a | cut -f1) (logs/lib.log)"
  # What must follow libghdl.a on the link line: the personality dispatch,
  # then the C and C++ runtime libraries ahead of libgnat.a, so that they own
  # the names libgnat.a also defines (memcpy, libm, the unwinder,
  # __gxx_personality_wasm0), then libgnat.a.
  { echo "-Wl,--wrap=_Unwind_CallPersonality"
    echo "-lc"
    echo "-lc++abi"
    echo "-lunwind"
    echo "$RTS/adalib/libgnat.a"
    # dlopen for grt-cdynload.c: wasi-libc's stubs, which fail cleanly.
    echo "-ldl"
  } > libghdl.link
}

stage_install() {
  local I=$B/install
  rm -rf $I; mkdir -p $I/lib $I/include/ghdl
  cp libghdl.a libghdl.link $I/lib/
  cp $S/src/synth/include/synth.h $NATIVE/install/include/ghdl/synth_gates.h $I/include/ghdl/
  # The VHDL libraries, with their sources (the .cf files refer to them).
  cp -r $NATIVE/install/lib/ghdl $I/lib/ghdl
  echo "install: $I ($(du -sh $I/lib/ghdl | cut -f1) of VHDL libraries)"
}

for s in ${*:-gen rts c ada lib install}; do stage_$s; done
