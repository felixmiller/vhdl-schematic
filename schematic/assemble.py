"""Assemble vhdl-schematic.html from the page template, the page script and
the gzip files made by build.sh.

Usage: assemble.py PAGE.html PAGE.js BUILD_DIR OUT.html EXAMPLES_DIR
Each embedded file becomes <script type="application/octet-stream" id=...>
with base64 text (never parsed as script, safe inside HTML). The
examples (EXAMPLES_DIR/*.vhd, then *.v, in file name order; first comment
line = title; NAME.tb.vhd or NAME.tb.v next to it is its testbench) become
a JSON list in <script type="application/json">.
"""
import base64
import glob
import json
import os
import sys

page_html, page_js, build, out, examples_dir = sys.argv[1:6]

EMBED = [
    ("worker-b64", "worker.js.gz"),
    ("simworker-b64", "sim-worker.js.gz"),
    ("vsimworker-b64", "vsim-worker.js.gz"),
    ("vcd-b64", "vcd.js.gz"),
    ("editor-b64", "editor.js.gz"),
    ("fst-b64", "fst.js.gz"),
    ("wave-b64", "wave.js.gz"),
    ("elk-b64", "elk.js.gz"),
    ("netlistsvg-b64", "netlistsvg.js.gz"),
    ("skin-colour-b64", "skin-colour.svg.gz"),
    ("skin-minimal-b64", "skin-minimal.svg.gz"),
    ("data-tar-b64", "data.tar.gz"),
    ("sources-b64", "sources.tar.gz"),
    ("yosys-wasm-b64", "yosys.wasm.gz"),
]


def b64(path):
    with open(path, "rb") as f:
        text = base64.b64encode(f.read()).decode("ascii")
    # Lines of 76 characters keep the file editable in ordinary editors.
    return "\n".join(text[i:i + 76] for i in range(0, len(text), 76))


with open(page_html, encoding="utf-8") as f:
    html = f.read()
with open(page_js, encoding="utf-8") as f:
    js = f.read()
for bad in ("</script", "<!--", "<script"):
    if bad in js.lower():
        sys.exit(f"page.js contains {bad!r}, which would break the inline script")

embedded = "\n".join(
    f'<script type="application/octet-stream" id="{eid}">\n{b64(f"{build}/{name}")}\n</script>'
    for eid, name in EMBED
)
examples = []
# VHDL examples (NAME.vhd with NAME.tb.vhd), then Verilog (NAME.v with
# NAME.tb.v); the first line is a comment with the title.
for ext, comment, lang in ((".vhd", "--", "vhdl"), (".v", "//", "verilog")):
    for path in sorted(glob.glob(os.path.join(examples_dir, "*" + ext))):
        if path.endswith(".tb" + ext):
            continue
        with open(path, encoding="utf-8") as f:
            text = f.read()
        tb = ""
        base = path[:-len(ext)]
        if os.path.exists(base + ".tb" + ext):
            with open(base + ".tb" + ext, encoding="utf-8") as f:
                tb = f.read()
        first = text.splitlines()[0] if text else ""
        if not first.startswith(comment):
            sys.exit(f"{path}: the first line must be a comment with the title")
        examples.append({"name": os.path.basename(base), "lang": lang, "title": first[len(comment):].strip(),
                         "text": text, "tb": tb})
if not examples:
    sys.exit(f"no examples in {examples_dir}")
# Inside a script element: no "<" at all (</script>, <!--), JSON escapes it.
examples_json = json.dumps(examples, ensure_ascii=False).replace("<", "\\u003c")
embedded += f'\n<script type="application/json" id="examples-json">\n{examples_json}\n</script>'
for marker in ("<!--EMBEDDED-->", "<!--PAGEJS-->"):
    if html.count(marker) != 1:
        sys.exit(f"page.html must contain {marker} once")
html = html.replace("<!--EMBEDDED-->", embedded)
html = html.replace("<!--PAGEJS-->", f"<script>\n{js}</script>")
with open(out, "w", encoding="utf-8") as f:
    f.write(html)
