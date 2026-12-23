"""Liberty files for the page's standard cell targets.

  liberty.py strip IN.lib OUT.lib SOURCE
      Keeps what Yosys's dfflibmap and abc -liberty read (library units; cell
      area and dont_use; pin direction and function; ff, latch and statetable
      groups) and drops timing, power, noise and templates. The licence
      header of IN (its first comment) is kept, followed by a note naming
      SOURCE and the change.

  liberty.py cells OUT.json PREFIX=FILE.lib ...
      Cell table for the page and the skin: for each cell its library, short
      name (PREFIX removed), kind (register, constant, arith, mux, logic or
      none), area, input pins, output functions and ff/latch description.
"""
import json
import re
import sys

TOKEN = re.compile(r'\s*("(?:[^"\\]|\\.)*"|[{}();:,]|[^\s{}();:,"]+)')


def parse(text):
    """Statements as (name, args, value, children) tuples."""
    text = re.sub(r"\\\r?\n", " ", text)
    text = re.sub(r"/\*.*?\*/", " ", text, flags=re.S)
    text = re.sub(r"^\s*//.*$", " ", text, flags=re.M)
    toks = TOKEN.findall(text)
    pos = 0

    def block():
        nonlocal pos
        out = []
        while pos < len(toks) and toks[pos] != "}":
            name = toks[pos]
            pos += 1
            if pos < len(toks) and toks[pos] == ":":
                pos += 1
                val = []
                while toks[pos] not in (";", "}"):
                    val.append(toks[pos])
                    pos += 1
                if toks[pos] == ";":
                    pos += 1
                out.append((name, None, " ".join(val), None))
            elif pos < len(toks) and toks[pos] == "(":
                pos += 1
                args = []
                while toks[pos] != ")":
                    if toks[pos] != ",":
                        args.append(toks[pos])
                    pos += 1
                pos += 1
                if pos < len(toks) and toks[pos] == "{":
                    pos += 1
                    children = block()
                    pos += 1
                    out.append((name, args, None, children))
                else:
                    if pos < len(toks) and toks[pos] == ";":
                        pos += 1
                    out.append((name, args, None, None))
        return out

    return block()


LIB_ATTRS = {"delay_model", "time_unit", "voltage_unit", "current_unit",
             "capacitive_load_unit", "pulling_resistance_unit", "leakage_power_unit",
             "technology", "revision"}
CELL_ATTRS = {"area", "dont_use", "dont_touch"}
CELL_GROUPS = {"pin", "bus", "bundle", "ff", "latch", "ff_bank", "latch_bank", "statetable"}
PIN_ATTRS = {"direction", "function", "three_state", "clock", "state_function",
             "internal_node", "x_function", "bus_type", "members"}
KEEP_ALL = {"ff", "latch", "ff_bank", "latch_bank", "statetable", "type"}


def kept(stmt, ctx):
    name, args, val, children = stmt
    if ctx in KEEP_ALL:
        return True
    if ctx == "library":
        return name in ("cell", "type") if children is not None else name in LIB_ATTRS
    if ctx == "cell":
        return name in CELL_GROUPS if children is not None else name in CELL_ATTRS
    if ctx in ("pin", "bus", "bundle"):
        return name == "pin" if children is not None else name in PIN_ATTRS
    return False


def emit(stmts, ctx, depth, out):
    ind = "  " * depth
    for st in stmts:
        if not kept(st, ctx):
            continue
        name, args, val, children = st
        if children is not None:
            out.append(f"{ind}{name} ({', '.join(args)}) {{")
            emit(children, name, depth + 1, out)
            out.append(f"{ind}}}")
        elif args is not None:
            out.append(f"{ind}{name} ({', '.join(args)});")
        else:
            out.append(f"{ind}{name} : {val};")


def strip(src_path, out_path, source):
    with open(src_path, encoding="utf-8", errors="replace") as f:
        text = f.read()
    m = re.match(r"\s*(/\*.*?\*/)", text, re.S)
    header = m.group(1) + "\n" if m else ""
    out = [header + f"/* {source}\n   Stripped by vhdl-schematic's schematic/liberty/liberty.py: timing,\n"
           "   power and noise data removed; cell functions and areas unchanged. */"]
    for name, args, val, children in parse(text):
        if name == "library":
            out.append(f"library ({', '.join(args)}) {{")
            emit(children, "library", 1, out)
            out.append("}")
    with open(out_path, "w", encoding="utf-8") as f:
        f.write("\n".join(out) + "\n")


def unquote(v):
    return v[1:-1] if v and v.startswith('"') and v.endswith('"') else v


def attrs(children):
    return {n: unquote(v) for n, a, v, c in children if v is not None}


def kind(short, info):
    if info.get("ff") or info.get("latch"):
        return "register"
    outs = info["outputs"]
    if not outs or all(f is None for f in outs.values()):
        return "none"
    if all(f in ("0", "1") for f in outs.values()):
        return "constant"
    if re.match(r"(fa|ha|fah\w*|addf|addh)(_\d+)?$", short):
        return "arith"
    if "mux" in short.lower():
        return "mux"
    return "logic"


def cells(out_path, specs):
    table = {}
    for spec in specs:
        prefix, path = spec.split("=", 1)
        with open(path, encoding="utf-8") as f:
            tree = parse(f.read())
        _, libargs, _, lib = next(st for st in tree if st[0] == "library")
        libname = unquote(libargs[0])
        for name, args, val, children in lib:
            if name != "cell":
                continue
            cell = unquote(args[0])
            a = attrs(children)
            info = {"lib": libname, "short": cell[len(prefix):] if cell.startswith(prefix) else cell,
                    "area": float(a["area"]) if "area" in a else None,
                    "inputs": [], "outputs": {}}
            for n, args2, v, ch in children:
                if n == "pin" and ch is not None:
                    pa = attrs(ch)
                    pin = unquote(args2[0])
                    if pa.get("direction") == "input":
                        info["inputs"].append(pin)
                    elif pa.get("direction") in ("output", "inout"):
                        info["outputs"][pin] = pa.get("function")
                        if "three_state" in pa:
                            info.setdefault("three_state", {})[pin] = pa["three_state"]
                elif n in ("ff", "latch") and ch is not None:
                    info[n] = {"vars": [unquote(x) for x in args2], **attrs(ch)}
            if a.get("dont_use") == "true":
                info["dont_use"] = True
            info["kind"] = kind(info["short"], info)
            table[cell] = info
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(table, f, separators=(",", ":"), sort_keys=True)
    kinds = {}
    for c in table.values():
        kinds[c["kind"]] = kinds.get(c["kind"], 0) + 1
    print(f"{len(table)} cells:", ", ".join(f"{k} {n}" for k, n in sorted(kinds.items())))


if __name__ == "__main__":
    if sys.argv[1:2] == ["strip"] and len(sys.argv) == 5:
        strip(*sys.argv[2:5])
    elif sys.argv[1:2] == ["cells"] and len(sys.argv) >= 4:
        cells(sys.argv[2], sys.argv[3:])
    else:
        sys.exit(__doc__)
