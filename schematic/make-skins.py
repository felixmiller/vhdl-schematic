"""Colour variants of netlistsvg's skin (lib/default.svg, MIT).

Usage: make-skins.py DEFAULT_SVG OUT_DIR [--cells STDCELLS.json] [CELL_LIBRARY.v ...]
Writes OUT_DIR/<scheme>.svg for every scheme below. In each cell template,
the first body shape (path, rect or circle) gets the fill of the cell's
category; port markers, inversion bubbles and the second XOR arc stay
unfilled. Light tints, so black lines and labels stay readable.

FPGA primitives (the modules of the given cell libraries, e.g. Yosys's
share/ice40/cells_sim.v) are classified by name into the same categories;
each category gets a copy of the generic template with its colour and the
primitive names as aliases (netlistsvg picks a template by alias, else the
last generic one, which stays the uncoloured fallback). Yosys's internal
cells (techlibs/common/simcells.v) without a symbol of their own are
classified the same way.

Standard cells (STDCELLS.json from liberty/liberty.py cells) are drawn with
their short name (the page removes the library prefix) and coloured by the
kind given there; the cells of Yosys's example library cmos_cells.lib whose
pins match a gate symbol (NAND, NOR, NOT, DFF) get that symbol.

The default skin draws $_ANDNOT_ (A & !B) as NAND and $_ORNOT_ (A | !B) as
NOR; they get symbols of their own: AND and OR with a bubble at input B.
"""
import json
import os
import re
import sys

CATEGORIES = {
    "input": ["inputExt"],
    "output": ["outputExt"],
    "constant": ["constant"],
    "logic": ["and", "nand", "or", "reduce_nor", "reduce_xor", "reduce_nxor", "not", "andnot", "ornot"],
    "arith": ["add", "sub"],
    "compare": ["eq", "lt", "le", "ge", "gt"],
    "mux": ["mux"],
    "register": ["dff", "dffn"],
    "module": ["generic"],
}

SCHEMES = {
    # Default: tints of the Okabe-Ito palette (distinguishable with the common
    # colour vision deficiencies); arithmetic and comparators share a hue.
    "okabe-ito": {
        "input": "#bfe3f7", "output": "#a6dccb", "constant": "#dddddd",
        "logic": "#f7d999", "arith": "#efbf99", "compare": "#efbf99",
        "mux": "#99c7e0", "register": "#f9f3b3", "module": "#ebc9dc",
    },
    # Switch in the page: only ports, registers and sub-entities coloured
    # (print, black-and-white projection).
    "minimal": {
        "input": "#cfe2f3", "output": "#d9ead3", "constant": "#ffffff",
        "logic": "#ffffff", "arith": "#ffffff", "compare": "#ffffff",
        "mux": "#ffffff", "register": "#fff2cc", "module": "#eeeeee",
    },
}

# FPGA primitives by name, first match wins; the rest (memories, PLLs not
# listed, hard IP) keep the generic template (category "module").
PRIMITIVE_RULES = [
    # Yosys's internal cells (simcells.v) that have no symbol in the skin.
    ("register", r"^\$_(DFF|DFFE|SDFF|SDFFE|SDFFCE|ALDFF|ALDFFE|DFFSR|DFFSRE|DLATCH|DLATCHSR|SR|FF)_\w*$"),
    ("mux", r"^\$_N?MUX\d*_$"),
    ("logic", r"^\$_(AOI3|OAI3|AOI4|OAI4|BUF|TBUF)_$"),
    ("module", r"^\$"),  # anything else internal: leave alone
    ("constant", r"^(GND|VCC|VHI|VLO)$"),
    ("input", r"^BUFG"),  # clock buffers and clock multiplexers
    ("output", r"(?<!I)OBUF|TOBUF|TBUF|^OB$|^OBZ"),
    ("mux", r"MUX|^CC_MX\d"),
    ("register", r"^(SB_DFF\w*|TRELLIS_FF|FD\w+|LD[CP]E\w*|CC_DFF|CC_DLT|DFF\w*"
                 r"|DL[CENPRS]*|IFS1P3\w*|OFS1P3\w*)$"),
    ("logic", r"LUT|L2T|^ICESTORM_LC$|^(AND|OR|XOR|NAND|NOR|XNOR|INV)\d"),
    ("arith", r"CARRY|CCU2|^ALU|ADDF|MULT|MAC|DSP|PADD|PREADD"),
    ("input", r"BUF|_IO\b|^SB_IO|^IO|^IB\w*$|^BB\w*$|DDR|^SB_GB|DCC|DCS|PLL|OSC"
              r"|^CC_LVDS|^GSR|^PUR|^CLKDIV|^DQS"),
]

SHAPE = re.compile(r'<(path|rect|circle)\b(?![^>]*\bfill=)')

# OR and NOR: the body outline is an open path whose fill would close with a
# straight line on the left; the filled path follows the concave back arc.
OR_BODY = 'd="M0,25 L0,25 L15,25 A15 12.5 0 0 0 15,0 L0,0"'
OR_BODY_CLOSED = 'd="M0,25 L15,25 A15 12.5 0 0 0 15,0 L0,0 A30 25 0 0 1 0,25 Z"'


# Gate symbols for cells of cmos_cells.lib (pins A, B, Y; C, D, Q).
GATE_SYMBOLS = {"NAND": "nand", "NOR": "reduce_nor", "NOT": "not", "DFF": "dff"}

ANDNOT = """<g s:type="andnot" transform="translate(150,150)" s:width="36" s:height="25">
    <s:alias val="$_ANDNOT_"/>

    <path d="M6,0 L6,25 L21,25 A15 12.5 0 0 0 21,0 Z" class="$cell_id"/>
    <path d="M0,5 L6,5" class="$cell_id"/>
    <circle cx="3" cy="20" r="3" class="$cell_id"/>

    <g s:x="0" s:y="5" s:pid="A"/>
    <g s:x="0" s:y="20" s:pid="B"/>
    <g s:x="36" s:y="12.5" s:pid="Y"/>
  </g>
"""
ORNOT = """<g s:type="ornot" transform="translate(250,150)" s:width="36" s:height="25">
    <s:alias val="$_ORNOT_"/>

    <path d="M6,25 L21,25 A15 12.5 0 0 0 21,0 L6,0 A30 25 0 0 1 6,25 Z" class="$cell_id"/>
    <path d="M0,5 L9,5" class="$cell_id"/>
    <circle cx="6" cy="20" r="3" class="$cell_id"/>

    <g s:x="0" s:y="5" s:pid="A"/>
    <g s:x="3" s:y="20" s:pid="B"/>
    <g s:x="36" s:y="12.5" s:pid="Y"/>
  </g>
"""


def fix_gates(skin):
    """ANDNOT and ORNOT: own symbols instead of the NAND and NOR ones."""
    for alias in ("$_ANDNOT_", "$_ORNOT_"):
        skin, n = re.subn(r'\s*<s:alias val="%s"/>' % re.escape(alias), "", skin)
        assert n == 1, alias
    pos = skin.index('<g s:type="generic"')
    return skin[:pos] + ANDNOT + "\n  " + ORNOT + "\n  " + skin[pos:]


def gate_aliases(skin, names):
    """Cells drawn with an existing gate symbol: alias after the last one."""
    for name in names:
        t = GATE_SYMBOLS[name]
        skin, n = re.subn(r'(<g s:type="%s"[^>]*>(?:\s*<s:alias val="[^"]*"/>)*)' % t,
                          lambda m: m.group(1) + f'\n    <s:alias val="{name}"/>', skin, count=1)
        assert n == 1, t
    return skin


def primitives(paths, stdcells, taken):
    """Cell names by category: modules of the cell libraries, standard
    cells by their short name; names the skin already knows are left out."""
    names = set()
    for path in paths:
        with open(path, encoding="utf-8", errors="replace") as f:
            names |= set(re.findall(r"^\s*module\s+\\?([A-Za-z$][A-Za-z0-9_$]*)", f.read(), re.M))
    found = {}
    seen = set(taken)
    for name in sorted(names - seen):
        for cat, rx in PRIMITIVE_RULES:
            if re.search(rx, name):
                if cat != "module":
                    found.setdefault(cat, []).append(name)
                seen.add(name)
                break
    for cell in sorted(stdcells.values(), key=lambda c: c["short"]):
        if cell["kind"] in CATEGORIES and cell["short"] not in seen:
            found.setdefault(cell["kind"], []).append(cell["short"])
            seen.add(cell["short"])
    return found


def generic_template(skin):
    """The generic template (with its nested groups) and its position."""
    start = skin.index('<g s:type="generic"')
    depth = 0
    for m in re.finditer(r"<g\b[^>]*?(/?)>|</g>", skin[start:]):
        if m.group(0) == "</g>":
            depth -= 1
        elif not m.group(1):
            depth += 1
        if depth == 0:
            end = start + m.end()
            return skin[start:end], start
    raise ValueError("generic template not closed")


def colour(skin, scheme):
    def template(m):
        cell_type, body = m.group(1), m.group(2)
        for cat, types in CATEGORIES.items():
            if cell_type in types:
                body = SHAPE.sub(lambda s: f'<{s.group(1)} fill="{scheme[cat]}"', body, count=1)
                body = body.replace(f'fill="{scheme[cat]}" {OR_BODY}', f'fill="{scheme[cat]}" {OR_BODY_CLOSED}')
        return f'<g s:type="{cell_type}"{body}</g>'
    # Cell templates do not nest other s:type groups before their end.
    return re.sub(r'<g s:type="([^"]+)"(.*?)</g>', template, skin, flags=re.S)


def add_primitives(skin, scheme, prims):
    """Coloured copies of the generic template, before the generic one."""
    generic, pos = generic_template(skin)
    copies = []
    for cat, names in prims.items():
        aliases = "".join(f'\n    <s:alias val="{n}"/>' for n in names)
        # netlistsvg writes the cell type into the first child (the label)
        # and replaces the last four children (the ports): aliases go after
        # the label.
        copy = re.sub(r'(<g s:type="generic"[^>]*>\s*<text\b[^>]*>[^<]*</text>)',
                      lambda m: m.group(1) + aliases, generic, count=1)
        copy = re.sub(r'(<rect\b[^>]*?)\s*fill="[^"]*"', r'\1', copy, count=1)
        copy = re.sub(r'(<rect\b[^>]*s:generic="body")', lambda m: m.group(1) + f' fill="{scheme[cat]}"', copy, count=1)
        copies.append(copy)
    return skin[:pos] + "\n  ".join(copies) + "\n  " + skin[pos:]


def main():
    src, out = sys.argv[1:3]
    args = sys.argv[3:]
    stdcells = {}
    if args[:1] == ["--cells"]:
        with open(args[1], encoding="utf-8") as f:
            stdcells = json.load(f)
        args = args[2:]
    with open(src, encoding="utf-8") as f:
        skin = fix_gates(f.read())
    gates = sorted(n for n in GATE_SYMBOLS if n in stdcells)
    skin = gate_aliases(skin, gates)
    taken = set(re.findall(r'<s:alias val="([^"]+)"', skin))
    prims = primitives(args, stdcells, taken)
    os.makedirs(out, exist_ok=True)
    for name, scheme in SCHEMES.items():
        coloured = colour(skin, scheme)
        if prims:
            coloured = add_primitives(coloured, scheme, prims)
        with open(os.path.join(out, f"{name}.svg"), "w", encoding="utf-8") as f:
            f.write(coloured)
    print("primitives:", ", ".join(f"{c} {len(n)}" for c, n in prims.items()))


main()
