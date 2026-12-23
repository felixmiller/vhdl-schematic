#!/bin/bash
# Milestone 3: build GHDL for wasm32 with GNAT-LLVM + emscripten.
# Runs inside ghdl-wasm:16.1.5. Usage: wasm-build.sh [gen] [c] [ada] [link]
# Output and logs in build/wasm.
set -u
S=/work/ghdl
B=/work/build/wasm
NATIVE=/work/build/native/obj
P=$(ls -d ~/.local/share/alire/toolchains/gnat_llvm_16.1.5_*)
RTS=$P/lib/gnat-llvm/wasm32/rts-wasm-emcc-eh
export PATH=$P/bin:$PATH
mkdir -p $B/gen $B/obj $B/logs
cd $B/obj

# Same as GHDL's default build (Makefile: OPT_FLAGS, ADA_FLAGS, WARN_ADAFLAGS).
OPT=${OPT:--O}
# -fno-strict-aliasing: the native GCC build at -O does not assume strict
# aliasing, GNAT-LLVM does (see the "possible aliasing problem" warnings).
GNATFLAGS="-gnat12 -gnaty3befhkmr -g -gnatwa -gnatwC -gnatf $OPT -gnata -gnatw.A -fno-strict-aliasing"
CFLAGS="-g $OPT -fwasm-exceptions -sSUPPORT_LONGJMP=wasm -DWITH_GNAT_RUN_TIME"
# fstapi.c needs zlib: emscripten port (also needed at link time)
ZLIB=-sUSE_ZLIB=1
INC="-aI$B/gen -aI$B/rts-extra -aI$S/src -aI$S/src/vhdl -aI$S/src/verilog -aI$S/src/synth
 -aI$S/src/grt -aI$S/src/psl -aI$S/src/vhdl/translate -aI$S/src/ghdldrv
 -aI$S/src/ortho -aI$S/src/ortho/mcode -aI$S/src/simul"
C_SRCS="ortho/mcode/memsegs_c.c ortho/mcode/wasm_stubs.c grt/config/jumps.c grt/config/times.c
 grt/grt-cstdio.c grt/grt-cgnatrts.c grt/grt-no_sundials_c.c grt/grt-cvpi.c
 grt/grt-cvhpi.c grt/grt-cdynload.c grt/fst/fstapi.c grt/fst/lz4.c
 grt/fst/fastlz.c"

stage_gen() {
  # Generated specs: same as the native configure, except the paths.
  for f in version.ads ghdlsynth_maybe.ads grt-readline.ads \
           grt-backtraces-impl.ads elf_arch.ads ortho_code-x86-flags.ads; do
    cp $NATIVE/$f $B/gen/
  done
  sed 's#"/work/build/native/install"#"/work/build/wasm/install"#' \
    $NATIVE/default_paths.ads > $B/gen/default_paths.ads
  # No code generator can run on wasm32: --interp by default.
  sed 's/Default_Interp : constant Boolean := False;/Default_Interp : constant Boolean := True;/' \
    $S/src/ghdldrv/ghdlrun_config.ads > $B/gen/ghdlrun_config.ads
  grep -q 'Default_Interp : constant Boolean := True' $B/gen/ghdlrun_config.ads ||
    echo "  gen: ghdlrun_config.ads not overridden"
  echo "gen: $(ls $B/gen | wc -l) specs"
}

# Runtime units GHDL needs that rts-wasm-emcc-eh lacks: taken at build time
# from the toolchain's full native runtime (same GCC 16.1 sources).
NATIVE_RTS=$P/lib/gnat-llvm/x86_64-pc-linux-gnu/rts-native/adainclude
RTS_EXTRA=${RTS_EXTRA:-"g-dirope g-sha1 g-hesora s-expllli"}

stage_rts() {
  # Copy the listed units, then whatever they "with" that the wasm runtime
  # lacks, until nothing new is needed.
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
      # Units named in with clauses, plus their parents (a child unit
      # depends on its parent without naming it).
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
  echo "rts: $(ls $B/rts-extra | wc -l) files: $(ls $B/rts-extra | sed 's/\..*//' | sort -u | tr '\n' ' ')"
  # gnatmake treats these as predefined units and does not compile them:
  # compile them here as the runtime itself is built (-gnatpg).
  : > $B/logs/rts.log
  for u in $(ls $B/rts-extra | sed 's/\..*//' | sort -u); do
    f=$B/rts-extra/$u.adb; [ -f $f ] || f=$B/rts-extra/$u.ads
    llvm-gcc -c -gnatpg --target=wasm32 -g $OPT --RTS=$RTS -I$B/rts-extra \
      $f -o $B/obj/$u.o >> $B/logs/rts.log 2>&1 || echo "  rts: $u FAILED to compile"
  done
  echo "rts: compiled $(cd $B/obj && ls $(ls $B/rts-extra | sed 's/\..*/.ali/' | sort -u) 2>/dev/null | wc -l) units (logs/rts.log)"
}

stage_c() {
  local ok=0 bad=0
  : > $B/logs/c.log
  for f in $C_SRCS; do
    o=$(basename ${f%.c}).o
    if emcc -c $CFLAGS $ZLIB -I$S/src/grt/fst -o $o $S/src/$f >> $B/logs/c.log 2>&1; then
      ok=$((ok+1))
    else
      bad=$((bad+1)); echo "  C FAILED: $f"
    fi
  done
  echo "c: $ok compiled, $bad failed (logs/c.log)"
}

stage_ada() {
  # -k: keep going, so one run shows every missing unit.
  llvm-gnatmake -c -k -j${JOBS:-2} --RTS=$RTS $INC ghdl_jit.adb \
    -cargs --target=wasm32 $GNATFLAGS > $B/logs/ada.log 2>&1
  echo "ada: exit $?, $(ls *.o | wc -l) objects (logs/ada.log)"
  grep -oE 'file "[^"]+" not found' $B/logs/ada.log | sort | uniq -c | sort -rn \
    > $B/logs/missing-units.txt
  echo "missing runtime files: $(wc -l < $B/logs/missing-units.txt)"
}

LDFLAGS="-fwasm-exceptions -sSUPPORT_LONGJMP=wasm $ZLIB -sEXIT_RUNTIME=1
 -sNODERAWFS=1 -sSTACK_SIZE=8MB -sALLOW_MEMORY_GROWTH=1
 --profiling-funcs"

stage_link() {
  # As gprbuild does it for a GNAT-LLVM main (see toolchain-check).
  llvm-gnatbind -o b__ghdl_jit.adb ghdl_jit.ali --RTS=$RTS -x -static \
    -O=objlist.txt > $B/logs/link.log 2>&1 &&
  llvm-gcc -c -x ada -gnatA --RTS=$RTS -gnatWb -gnatiw -gnatws \
    --target=wasm32 -g $OPT b__ghdl_jit.adb -o b__ghdl_jit.o >> $B/logs/link.log 2>&1 &&
  emcc b__ghdl_jit.o $(grep -v '^-' objlist.txt) \
    $(for f in $C_SRCS; do echo $(basename ${f%.c}).o; done) \
    $LDFLAGS $RTS/adalib/libgnat.a -o $B/ghdl.js >> $B/logs/link.log 2>&1
  echo "link: exit $?, $(grep -c 'signature mismatch' $B/logs/link.log) signature mismatches, $(grep -c 'undefined symbol' $B/logs/link.log) undefined symbols (logs/link.log)"
}

# Browser variant (vhdl-schematic's simulation): same objects, in-memory file
# system instead of NODERAWFS, a factory function GhdlModule, one callMain
# per instance (the runtime exits after main), GHDL_PREFIX set through ENV.
WEB_LDFLAGS="-fwasm-exceptions -sSUPPORT_LONGJMP=wasm $ZLIB -sEXIT_RUNTIME=1
 -sSTACK_SIZE=8MB -sALLOW_MEMORY_GROWTH=1 -O2
 -sMODULARIZE=1 -sEXPORT_NAME=GhdlModule -sENVIRONMENT=web,worker,node
 -sINVOKE_RUN=0 -sFORCE_FILESYSTEM=1 -sEXPORTED_RUNTIME_METHODS=FS,callMain,ENV"

stage_link_web() {
  mkdir -p $B/web
  [ -f b__ghdl_jit.o ] || { echo "link_web: run the link stage first"; return 1; }
  emcc b__ghdl_jit.o $(grep -v '^-' objlist.txt) \
    $(for f in $C_SRCS; do echo $(basename ${f%.c}).o; done) \
    $WEB_LDFLAGS $RTS/adalib/libgnat.a -o $B/web/ghdl-web.js > $B/logs/link-web.log 2>&1
  echo "link_web: exit $?, $(grep -c 'signature mismatch' $B/logs/link-web.log) signature mismatches (logs/link-web.log)"
}

for s in ${*:-gen c}; do stage_$s; done
