#!/bin/bash
# Milestone 2: build the toolchain check and run each case under node.
# Runs inside ghdl-wasm:16.1.5 (see ../scripts/docker-run.sh).
# Usage: run.sh [O1 O0 O2]
set -u
cd "$(dirname "$0")"
opts=${*:-O1 O0 O2}
mkdir -p logs
alr -n update > logs/alr-update.log 2>&1 || { cat logs/alr-update.log; exit 1; }

# Expected result per case: exit status, or "trap" for a wasm trap that
# documents a known porting issue (the case is then reported as "known").
expect_status() {
  case "$1" in
    misc_exit_status) echo 3 ;;
    sjlj_ghdl_decl|misc_sig_mismatch) echo trap ;;
    *) echo 0 ;;
  esac
}

for opt in $opts; do
  case $opt in O0) o=-O0 ;; O1) o=-O ;; O2) o=-O2 ;; esac
  mkdir -p obj/$opt/c
  echo "== $opt: build"
  if ! emcc -c -g $o -fwasm-exceptions -sSUPPORT_LONGJMP=wasm \
         csrc/tc_c.c -o obj/$opt/c/tc_c.o > logs/build-$opt.log 2>&1 ||
     ! alr -n exec -- gprbuild -p -P toolchain_check.gpr -XOPT=$opt \
         >> logs/build-$opt.log 2>&1; then
    echo "build failed, see toolchain-check/logs/build-$opt.log"
    tail -20 logs/build-$opt.log
    continue
  fi
  grep -iE 'warning|mismatch' logs/build-$opt.log | grep -v '^\s*$' | sed 's/^/   build: /' | sort -u
  js=$PWD/bin/$opt/toolchain_check.js
  rm -rf run/$opt; mkdir -p run/$opt; cd run/$opt
  echo "from the host" > tc_in.txt
  for c in $(node "$js"); do
    node "$js" "$c" > "$c.log" 2>&1
    st=$?
    exp=$(expect_status "$c")
    res=$(grep -oE '^(PASS|FAIL) ' "$c.log" | tr -d ' ')
    [ -z "$res" ] && res=NONE
    if [ "$c" = files_host ] && ! grep -qx 'from wasm' tc_host_out.txt 2>/dev/null; then
      res="FAIL(host file)"
    fi
    if [ "$exp" = trap ]; then
      if grep -q 'RuntimeError: unreachable' "$c.log"; then verdict=known; res=TRAP; else verdict=BAD; fi
    elif [ "$res" = PASS ] && [ "$st" = "$exp" ]; then verdict=ok; else verdict=BAD; fi
    printf '   %-4s %-18s status=%-3s %s\n' "$verdict" "$c" "$st" "$res"
    [ $verdict = ok ] && grep -h '^  info' "$c.log" | sed 's/^/        /'
    if [ $verdict = BAD ]; then sed 's/^/        | /' "$c.log" | grep -vE '^\s*\|\s+ok ' | head -25; fi
  done
  cd ../..
done
