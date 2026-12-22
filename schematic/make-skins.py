"""Colour variants of netlistsvg's skin (lib/default.svg, MIT).

Usage: make-skins.py DEFAULT_SVG OUT_DIR
Writes OUT_DIR/<scheme>.svg for every scheme below. In each cell template,
the first body shape (path, rect or circle) gets the fill of the cell's
category; port markers, inversion bubbles and the second XOR arc stay
unfilled. Light tints, so black lines and labels stay readable.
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

SHAPE = re.compile(r'<(path|rect|circle)\b(?![^>]*\bfill=)')


def colour(skin, scheme):
    def template(m):
        cell_type, body = m.group(1), m.group(2)
        for cat, types in CATEGORIES.items():
            if cell_type in types:
                body = SHAPE.sub(lambda s: f'<{s.group(1)} fill="{scheme[cat]}"', body, count=1)
        return f'<g s:type="{cell_type}"{body}</g>'
    # Cell templates do not nest other s:type groups before their end.
    return re.sub(r'<g s:type="([^"]+)"(.*?)</g>', template, skin, flags=re.S)


def main():
    src, out = sys.argv[1:3]
    with open(src, encoding="utf-8") as f:
        skin = f.read()
    os.makedirs(out, exist_ok=True)
    for name, scheme in SCHEMES.items():
        with open(os.path.join(out, f"{name}.svg"), "w", encoding="utf-8") as f:
            f.write(colour(skin, scheme))


main()
