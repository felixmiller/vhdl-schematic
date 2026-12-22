#!/bin/bash
# Yosys handoff, milestones 1 and 6: two checks of the built-in ghdl command.
# 1. Equivalence: counter.vhd read through `ghdl` (gold) against the Verilog
#    written by `ghdl synth --out=verilog` (gate), proven by Yosys equiv_*.
# 2. Mixed: a Verilog top instantiating a VHDL entity, synthesized for iCE40.
# Usage: equiv-check.sh NAME  (env YOSYS: yosys command, GHDL: native ghdl
#        used only to write the reference Verilog)
set -u
name=$1
R=/work/build/equiv/$name
rm -rf "$R"; mkdir -p "$R"; cd "$R"
cp /work/libghdl-check/counter.vhd /work/demo/designs/pwm.vhd /work/demo/designs/top.v .
"$GHDL" synth --std=08 --out=verilog counter.vhd -e counter > counter_ref.v 2> ghdl-synth.err || {
  echo "ghdl synth failed"; cat ghdl-synth.err; exit 1; }
$YOSYS -q -l equiv.log -p "
  ghdl --std=08 counter.vhd -e counter; rename counter gold; design -stash gold;
  read_verilog counter_ref.v; rename counter gate; design -stash gate;
  design -copy-from gold -as gold gold; design -copy-from gate -as gate gate;
  proc; opt_clean; async2sync;
  equiv_make gold gate equiv; hierarchy -top equiv;
  equiv_simple -seq 5; equiv_induct -seq 5; equiv_status -assert" > equiv.out 2>&1
st=$?
echo "equiv: exit $st, $(grep -o 'Found [0-9]* \$equiv cells.*' equiv.log | head -1)$(grep -o 'Equivalence successfully proven!' equiv.log)"
$YOSYS -q -l mixed.log -p "
  ghdl --std=08 pwm.vhd -e pwm; read_verilog top.v;
  synth_ice40 -top top -json mixed.json; tee -o mixed-stat.txt stat" > mixed.out 2>&1
st=$?
echo "mixed: exit $st, $(grep -E '^ +[0-9]+ cells$' mixed-stat.txt | head -1 | tr -s ' '), json $(stat -c %s mixed.json 2>/dev/null) bytes"
