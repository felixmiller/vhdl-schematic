#!/bin/bash
# Milestone 1: build GHDL v6.1.0 with the mcode backend (runs in ghdl-native).
set -e
mkdir -p "$HOME"
B=/work/build/native
mkdir -p $B/obj
cd $B/obj
[ -f Makefile ] || ../../../ghdl/configure --prefix=$B/install
make GNATMAKE="gnatmake -j${JOBS:-2}"
make install
$B/install/bin/ghdl --version
