#!/bin/bash
# Run testsuite/gna on a private copy of the testsuite.
# Usage: run-gna.sh NAME GHDL [suite_driver options, e.g. --dir=issue1420]
# Env: JOBS (default 3), GHWDUMP, REAL_GHDL / GHDL_RUN_TIMEOUT for the wrapper.
set -e
mkdir -p "$HOME"
name=$1; export GHDL=$2; shift 2
R=/work/build/runs/$name
rm -rf "$R"; mkdir -p "$R"
cp -r /work/ghdl/testsuite /work/ghdl/scripts "$R"/
export GHWDUMP=${GHWDUMP:-/work/build/native/install/bin/ghwdump}
cd "$R/testsuite/gna"
start=$(date +%s)
../suite_driver.sh gna -k -j${JOBS:-3} "$@" > "$R/gna.log" 2>&1 || true
end=$(date +%s)
total=$(ls *.testresult | wc -l)
failed=$(wc -w < gna.failures)
echo "$name: $((total - failed)) of $total passed in $((end - start)) s" | tee "$R/summary.txt"
echo "failed: $(cat gna.failures)" | tee -a "$R/summary.txt"
