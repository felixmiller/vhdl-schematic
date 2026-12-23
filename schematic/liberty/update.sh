#!/bin/bash
# Fetches the standard cell libraries at pinned commits and writes their
# stripped versions (liberty.py strip) into this directory. Only needed to
# change a library; the build uses the stripped files.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

ORFS=The-OpenROAD-Project/OpenROAD-flow-scripts
ORFS_SHA=a535bec8a8ea1c271d62033715aa6553ed124e4b
IHP=IHP-GmbH/IHP-Open-PDK
IHP_SHA=e73adb4045731ddec21634146d536380057f6a26

fetch() {  # repo sha path
  curl -fsSL "https://raw.githubusercontent.com/$1/$2/$3" -o "$tmp/$(basename "$3")"
  case $3 in *.gz) gunzip -f "$tmp/$(basename "$3")" ;; esac
}
fetch $ORFS $ORFS_SHA flow/platforms/sky130hd/lib/sky130_fd_sc_hd__tt_025C_1v80.lib
fetch $ORFS $ORFS_SHA flow/platforms/gf180/lib/gf180mcu_fd_sc_mcu7t5v0__tt_025C_5v00.lib.gz
fetch $IHP $IHP_SHA ihp-sg13g2/libs.ref/sg13g2_stdcell/lib/sg13g2_stdcell_typ_1p20V_25C.lib

# The SKY130 file carries no licence header; this is the one of its source
# repository (google/skywater-pdk-libs-sky130_fd_sc_hd, Apache-2.0).
sky=$tmp/sky130_fd_sc_hd__tt_025C_1v80.lib
{ printf '/*\n * Copyright 2020 The SkyWater PDK Authors\n *\n * Licensed under the Apache License, Version 2.0 (the "License");\n'
  printf ' * you may not use this file except in compliance with the License.\n * You may obtain a copy of the License at\n *\n'
  printf ' *     https://www.apache.org/licenses/LICENSE-2.0\n *\n'
  printf ' * Unless required by applicable law or agreed to in writing, software\n'
  printf ' * distributed under the License is distributed on an "AS IS" BASIS,\n'
  printf ' * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.\n'
  printf ' * See the License for the specific language governing permissions and\n * limitations under the License.\n */\n'
  cat "$sky"; } > "$sky.h" && mv "$sky.h" "$sky"

for f in "$tmp"/*.lib; do
  b=$(basename "$f")
  case $b in
    sg13g2*) src="Source: github.com/$IHP at $IHP_SHA, ihp-sg13g2/libs.ref/sg13g2_stdcell/lib/$b." ;;
    sky130*) src="Source: github.com/$ORFS at $ORFS_SHA, flow/platforms/sky130hd/lib/$b." ;;
    gf180*)  src="Source: github.com/$ORFS at $ORFS_SHA, flow/platforms/gf180/lib/$b.gz." ;;
  esac
  python3 -I "$here/liberty.py" strip "$f" "$here/$b" "$src"
  echo "$b: $(wc -c < "$f") -> $(wc -c < "$here/$b") bytes"
done
