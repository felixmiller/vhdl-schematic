"""Colour variants of netlistsvg's skin (lib/default.svg, MIT).

Usage: make-skins.py DEFAULT_SVG OUT_DIR [CELL_LIBRARY.v ...]
Writes OUT_DIR/<scheme>.svg for every scheme below. In each cell template,
the first body shape (path, rect or circle) gets the fill of the cell's
category; port markers, inversion bubbles and the second XOR arc stay
unfilled. Light tints, so black lines and labels stay readable.

FPGA primitives (the modules of the given cell libraries, e.g. Yosys's
share/ice40/cells_sim.v) are classified by name into the same categories;
each category gets a copy of the generic template with its colour and the
primitive names as aliases (netlistsvg picks a template by alias, else the
last generic one, which stays the uncoloured fallback).
"""
import os
import re
import sys

CATEGORIES = {
    "input": ["inputExt"],
    "output": ["outputExt"],
    "constant": ["constant"],
    "logic": ["and", "nand", "or", "reduce_nor", "reduce_xor", "reduce_nxor", "not"],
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


def primitives(paths):
    """Module names of the cell libraries, by category."""
    names = set()
    for path in paths:
        with open(path, encoding="utf-8", errors="replace") as f:
            names |= set(re.findall(r"^\s*module\s+\\?([A-Za-z][A-Za-z0-9_]*)", f.read(), re.M))
    found = {}
    for name in sorted(names):
        for cat, rx in PRIMITIVE_RULES:
            if re.search(rx, name):
                found.setdefault(cat, []).append(name)
                break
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
    with open(src, encoding="utf-8") as f:
        skin = f.read()
    prims = primitives(sys.argv[3:])
    os.makedirs(out, exist_ok=True)
    for name, scheme in SCHEMES.items():
        coloured = colour(skin, scheme)
        if prims:
            coloured = add_primitives(coloured, scheme, prims)
        with open(os.path.join(out, f"{name}.svg"), "w", encoding="utf-8") as f:
            f.write(coloured)
    print("primitives:", ", ".join(f"{c} {len(n)}" for c, n in prims.items()))


main()
