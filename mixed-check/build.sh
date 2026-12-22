#!/bin/bash
# Milestone 2 (Yosys handoff): one wasm32-wasip1 module from Ada (GNAT-LLVM
# 16.1.5, rts-wasm-wasi-eh-exnref) and C++ (wasi-sdk 33), linked by wasi-sdk's
# clang++ with exnref EH. Runs inside ghdl-wasm:16.1.5 (scripts/docker-run.sh).
# Usage: build.sh [O1 O0 O2]          default O1
#        VARIANT=plain build.sh ...   link without the EH glue (shows the clash)
#        VARIANT=nowrap build.sh ...  glue without the personality dispatch
set -u
cd "$(dirname "$0")"
T=$(ls -d ~/.local/share/alire/toolchains/gnat_llvm_16.1.5_*)
SDK=${WASI_SDK:-/work/ext/wasi-sdk/wasi-sdk-33.0-x86_64-linux}
RTS=$T/lib/gnat-llvm/wasm32/rts-wasm-wasi-eh-exnref
export GNAT_WASM_EH=exnref PATH=$T/bin:$PATH
TGT=--target=wasm32-wasip1
EH="-fwasm-exceptions -mllvm -wasm-use-legacy-eh=false"
TRACE=
for s in _Unwind_CallPersonality _Unwind_RaiseException __wasm_lpad_context \
         __gxx_personality_wasm0 __gnat_personality_v0 __cpp_exception memcpy malloc; do
  TRACE="$TRACE -Wl,--trace-symbol=$s"
done
variant=${VARIANT:-glue}
rc=0
for opt in ${*:-O1}; do
  case $opt in O0) o=-O0 ;; O1) o=-O1 ;; O2) o=-O2 ;; *) echo "bad $opt"; exit 2 ;; esac
  O=obj/$variant-$opt
  rm -rf "$O"; mkdir -p "$O" bin logs
  log=logs/build-$variant-$opt.log
  echo "== build $variant $opt"
  (
    set -e -x
    cd "$O"
    llvm-gnatmake -c --RTS=$RTS -aI../../src mixed.adb \
      -cargs $TGT $o -g -gnata -gnat12 -gnatwa
    llvm-gnatbind -Lmixed_ -n --RTS=$RTS -x -o b__mixed.adb -O=objlist.txt mixed.ali
    llvm-gcc -c -x ada -gnatA --RTS=$RTS -gnatWb -gnatiw -gnatws $TGT $o -g b__mixed.adb
    cd ../..
    $SDK/bin/clang++ $TGT $EH $o -g -Wall -c csrc/main.cpp -o $O/main.o
    glue= order=
    if [ "$variant" != plain ]; then
      for f in raise-gcc-mixed argv-mixed; do
        $SDK/bin/clang $TGT $EH $o -g -DIN_RTS -DSTANDALONE -I$RTS/adainclude -c ../wasi-glue/$f.c -o $O/$f.o
      done
      glue="$O/raise-gcc-mixed.o $O/argv-mixed.o"
      if [ "$variant" = glue ]; then
        $SDK/bin/clang $TGT $EH $o -g -Wall -c ../wasi-glue/wasm_mixed_eh.c -o $O/wasm_mixed_eh.o
        glue="$glue $O/wasm_mixed_eh.o -Wl,--wrap=_Unwind_CallPersonality"
      fi
      # wasi-libc, libc++abi and libunwind own the names libgnat.a also defines
      order="-lc -lc++abi -lunwind"
    fi
    $SDK/bin/clang++ $TGT $EH $o -g $O/main.o $O/b__mixed.o \
      $(sed "s|^|$O/|; s|^$O//|/|" $O/objlist.txt) $glue \
      $order $RTS/adalib/libgnat.a -lunwind \
      -Wl,--fatal-warnings -Wl,--stack-first,-z,stack-size=8388608 \
      -Wl,-Map=$O/mixed.map -Wl,--why-extract=$O/why-extract.txt $TRACE \
      -o bin/mixed-$variant-$opt.wasm
  ) > "$log" 2>&1
  st=$?
  grep -E 'warning|error' "$log" | grep -v '^+' | sort -u | sed 's/^/   /'
  grep -E ': definition of' "$log" | sed 's|.*/||; s/^/   owner: /' | sort -u
  [ -f $O/why-extract.txt ] && echo "   libgnat members: $(grep -o 'libgnat.a([^)]*)' $O/why-extract.txt | sed 's/.*(//; s/)//' | sort -u | tr '\n' ' ')"
  if [ $st -ne 0 ]; then echo "   build failed ($st), see mixed-check/$log"; rc=1; fi
done
exit $rc
