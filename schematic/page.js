// Page logic of vhdl-schematic.html: unpacks the embedded data, starts the
// worker, runs GHDL and Yosys there and draws the JSON netlist with
// netlistsvg. window.schematic exposes the state for automated tests.
const $ = (id) => document.getElementById(id);

// Examples: schematic/examples/*.vhd, embedded by assemble.py as JSON
// ({ name, title, text }, title = first comment line).
const EXAMPLES = JSON.parse($('examples-json').textContent);

const state = { ready: false, runs: 0, last: null };
window.schematic = state;

function setStatus(text, error = false) {
  $('status').textContent = text;
  $('status').classList.toggle('error', error);
  $('status').classList.remove('jump');
  // Work in progress ("synthesizing…" and the like): spinner.
  $('status').classList.toggle('busy', !error && text.endsWith('…'));
}

// Embedded data: gzip, then base64, in a script element of type
// application/octet-stream (see assemble.py).
async function unpack(id) {
  const b64 = $(id).textContent.trim();
  const resp = await fetch(`data:application/octet-stream;base64,${b64}`);
  const stream = resp.body.pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).arrayBuffer();
}

// The worker and netlistsvg are embedded like the data (gzip, base64) and
// loaded from blob URLs: inline, their text could confuse the HTML parser.
async function blobUrl(id) {
  return URL.createObjectURL(new Blob([await unpack(id)], { type: 'text/javascript' }));
}
async function loadScript(id) {
  const s = document.createElement('script');
  s.src = await blobUrl(id);
  await new Promise((resolve, reject) => { s.onload = resolve; s.onerror = reject; document.head.append(s); });
}

let worker;
const pending = new Map();
let nextId = 1;
let onReady;
const workerReady = new Promise((resolve, reject) => { onReady = { resolve, reject }; });
async function startWorker() {
  worker = new Worker(await blobUrl('worker-b64'));
  worker.onmessage = (ev) => {
    const m = ev.data;
    if (m.type === 'ready') onReady.resolve(m.ms);
    else if (m.type === 'error' && m.id === undefined) onReady.reject(new Error(m.error));
    else { pending.get(m.id)(m); pending.delete(m.id); }
  };
  worker.onerror = (e) => onReady.reject(new Error(e.message || 'worker failed'));
}

function request(msg, transfer = []) {
  const id = nextId++;
  return new Promise((resolve) => {
    pending.set(id, resolve);
    worker.postMessage({ ...msg, id }, transfer);
  });
}
function yosys(binary, args, files, outputs) {
  return request({ type: 'run', binary, args, files, outputs });
}

// Synthesis per target: the RTL schematic and generic gates use the embedded
// Yosys (no ABC); the FPGA flows need the second module with ABC, a separate
// file next to the page (targets/), fetched on first use and then kept by
// the browser cache. I/O buffers are left out where the flow allows it.
const TARGETS = {
  rtl: { cmd: null, binary: 'main' },
  generic: { cmd: 'synth', binary: 'main' },
  ice40: { cmd: 'synth_ice40', binary: 'targets' },
  ecp5: { cmd: 'synth_ecp5', binary: 'targets' },
  gowin: { cmd: 'synth_gowin -noiopads', binary: 'targets' },
  gatemate: { cmd: 'synth_gatemate -noiopad', binary: 'targets' },
  'gatemate-luttree': { cmd: 'synth_gatemate -noiopad -luttree', binary: 'targets' },
  xilinx: { cmd: 'synth_xilinx -noiopad', binary: 'targets' },
};
// Gate sets: flip-flops reduced to plain D flip-flops (enables and
// synchronous resets become gates), then ABC maps the logic to the gates
// (NOT is always added). {top} is replaced by " -top <entity>" or nothing.
const DFF_PLAIN = 'dfflegalize -cell $_DFF_P_ 01 -cell $_DFF_PP0_ 01 -cell $_DFF_PP1_ 01 '
  + '-cell $_DFFSR_PPP_ 01 -cell $_DLATCH_P_ 01';
for (const [key, g] of Object.entries({
  'gates-andor': 'AND,OR', 'gates-simple': 'simple', 'gates-nand': 'NAND', 'gates-nor': 'NOR',
  'gates-cmos2': 'cmos2', 'gates-all': 'gates',
})) TARGETS[key] = { cmd: `synth -flatten{top}; ${DFF_PLAIN}; abc -g ${g}; opt_clean`, binary: 'targets' };
// Standard cells: the usual Yosys ASIC flow with a Liberty file (stripped
// copies in schematic/liberty, at /share/liberty in the targets data).
for (const [key, lib] of Object.entries({
  'cells-cmos': 'cmos_cells.lib',
  'cells-sky130': 'sky130_fd_sc_hd__tt_025C_1v80.lib',
  'cells-gf180': 'gf180mcu_fd_sc_mcu7t5v0__tt_025C_5v00.lib',
  'cells-ihp': 'sg13g2_stdcell_typ_1p20V_25C.lib',
})) {
  const L = `/share/liberty/${lib}`;
  TARGETS[key] = {
    cmd: `synth -flatten{top}; dfflibmap -liberty ${L}; abc -liberty ${L}; opt_clean; stat -liberty ${L}`,
    binary: 'targets',
  };
}

// Fetch a gzip file, with progress in the status line; returns the
// uncompressed bytes. (A server may already have removed the gzip layer.)
async function fetchGz(url, what) {
  const resp = await fetch(url);
  if (!resp.ok) throw new Error(`${url}: HTTP ${resp.status}`);
  const total = Number(resp.headers.get('content-length')) || 0;
  const reader = resp.body.getReader();
  const chunks = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    got += value.length;
    if (what) setStatus(`loading ${what}: ${(got / 1048576).toFixed(1)}${total ? ` of ${(total / 1048576).toFixed(1)}` : ''} MB…`);
  }
  const blob = new Blob(chunks);
  const head = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
  if (head[0] !== 0x1f || head[1] !== 0x8b) return blob.arrayBuffer();
  return new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}

let targetsLoading = null;
function loadTargets() {
  if (!targetsLoading) {
    targetsLoading = (async () => {
      if (location.protocol === 'file:') {
        throw new Error('the synthesis targets are a separate file that the browser does not load '
          + 'for a page opened from disk: use the hosted page or any web server');
      }
      const t0 = performance.now();
      const wasm = await fetchGz('targets/yosys-targets.wasm.gz', 'synthesis targets');
      const data = await fetchGz('targets/targets-data.tar.gz');
      state.stdcells = JSON.parse(new TextDecoder().decode(await fetchGz('targets/stdcells.json.gz')));
      setStatus('compiling synthesis targets…');
      const r = await request({ type: 'load-targets', wasm, data }, [wasm, data]);
      if (r.error) throw new Error(r.error);
      state.targetsMs = performance.now() - t0;
    })().catch((e) => { targetsLoading = null; throw e; });
  }
  return targetsLoading;
}

// Pan and zoom of the drawn SVG (CSS transform inside #view).
const view = { scale: 1, x: 0, y: 0, svg: null };
function applyTransform() {
  if (view.svg) view.svg.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.scale})`;
}
function fit() {
  if (!view.svg) return;
  const box = $('view').getBoundingClientRect();
  const w = view.svg.width.baseVal.value || 1;
  const h = view.svg.height.baseVal.value || 1;
  view.scale = Math.min(box.width / w, box.height / h, 2) * 0.95;
  view.x = (box.width - w * view.scale) / 2;
  view.y = (box.height - h * view.scale) / 2;
  applyTransform();
}
function zoom(factor, cx, cy) {
  const box = $('view').getBoundingClientRect();
  const px = cx ?? box.width / 2;
  const py = cy ?? box.height / 2;
  const s = Math.min(Math.max(view.scale * factor, 0.05), 20);
  view.x = px - (px - view.x) * (s / view.scale);
  view.y = py - (py - view.y) * (s / view.scale);
  view.scale = s;
  applyTransform();
}
$('view').addEventListener('wheel', (ev) => {
  ev.preventDefault();
  const box = $('view').getBoundingClientRect();
  zoom(ev.deltaY < 0 ? 1.15 : 1 / 1.15, ev.clientX - box.left, ev.clientY - box.top);
}, { passive: false });
$('view').addEventListener('pointerdown', (ev) => {
  const start = { x: ev.clientX - view.x, y: ev.clientY - view.y };
  const down = { x: ev.clientX, y: ev.clientY, target: ev.target };
  $('view').classList.add('dragging');
  $('view').setPointerCapture(ev.pointerId);
  const move = (e) => { view.x = e.clientX - start.x; view.y = e.clientY - start.y; applyTransform(); };
  const up = (e) => {
    $('view').classList.remove('dragging');
    $('view').removeEventListener('pointermove', move);
    $('view').removeEventListener('pointerup', up);
    // Hardly moved: a click, which selects the cell under the pointer.
    if (Math.hypot(e.clientX - down.x, e.clientY - down.y) < 4) clickAt(down.target);
  };
  $('view').addEventListener('pointermove', move);
  $('view').addEventListener('pointerup', up);
});
// ---- Selection and cell details -------------------------------------------
// netlistsvg gives every cell group the id "cell_<Yosys cell name>". A click
// (a press without dragging) selects the cell under the pointer and shows
// its type, parameters and connections; LUTs also show their function as a
// KV map (up to 4 variables) or a truth table.
const sel = { id: null, info: null };
let lutView = 'kv';
try { lutView = localStorage.getItem('vhdl-schematic-lutview') || 'kv'; } catch (e) { /* no storage */ }

const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

// Bit number -> signal name (acc[2]), preferring names that are not hidden.
function signalNames(module) {
  const names = new Map();
  for (const [name, n] of Object.entries(module.netnames || {})) {
    const hidden = !!n.hide_name;
    n.bits.forEach((b, i) => {
      if (typeof b !== 'number') return;
      const idx = n.upto ? (n.offset || 0) + n.bits.length - 1 - i : (n.offset || 0) + i;
      const label = n.bits.length > 1 ? `${name}[${idx}]` : name;
      const prev = names.get(b);
      if (!prev || (prev.hidden && !hidden) || (prev.hidden === hidden && label.length < prev.label.length)) {
        names.set(b, { label, hidden });
      }
    });
  }
  return names;
}
function bitText(names, b) {
  if (typeof b === 'string') return `'${b}'`;
  const n = names.get(b);
  if (!n) return `net ${b}`;
  return n.hidden ? `net ${b}` : n.label;
}
function bitsText(names, bits) {
  if (!bits.length) return 'unconnected';
  const all = bits.map((b) => bitText(names, b));
  // Nets without a visible name: say so instead of listing net numbers.
  if (all.every((t) => t.startsWith('net '))) return `internal (${all.length} bit${all.length > 1 ? 's' : ''})`;
  // name[3] name[2] ... -> name[3:0]
  const m = all.map((t) => /^(.*)\[(\d+)\]$/.exec(t));
  if (all.length > 1 && m.every((x) => x && x[1] === m[0][1])) {
    const idx = m.map((x) => Number(x[2]));
    const asc = idx.every((v, i) => i === 0 || v === idx[i - 1] + 1);
    if (asc) return `${m[0][1]}[${idx[idx.length - 1]}:${idx[0]}]`;
  }
  return all.length > 8 ? `${all.slice(0, 8).join(', ')}, … (${all.length} bits)` : all.join(', ');
}

// Parameter values: Yosys writes bit vectors as binary strings.
function paramText(name, v) {
  if (typeof v !== 'string' || !/^[01xz]+$/.test(v)) return String(v).trim();
  if (/[xz]/.test(v)) return `${v.length}'b${v}`;
  if (v.length <= 32 && !/INIT/i.test(name)) return String(parseInt(v, 2));
  let hex = '';
  for (let i = v.length; i > 0; i -= 4) hex = parseInt(v.slice(Math.max(0, i - 4), i), 2).toString(16) + hex;
  return `${v.length}'h${hex}`;
}

// LUT function. All supported LUTs index their table with the inputs in
// pin order, first pin (I0 or A) as the lowest bit (as their simulation
// models in Yosys's cells_sim.v do). Returns null for other cells.
const LUT_PIN = /^(I[0-9]|[A-D])$/;
function pinOrder(a, b) { return a.localeCompare(b, 'en', { numeric: true }); }
function initBits(v, size) {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  let bits;
  if (/^[01xz]+$/.test(t)) bits = [...t].reverse().map((c) => (c === '1' ? 1 : c === '0' ? 0 : null));
  else if (/^0x[0-9a-f]+$/i.test(t)) {
    bits = [];
    for (const d of [...t.slice(2)].reverse()) {
      const n = parseInt(d, 16);
      for (let k = 0; k < 4; k++) bits.push((n >> k) & 1);
    }
  } else return null;
  if (bits.length < size) return null;
  return bits.slice(0, size);
}
// GateMate LUT trees (CPE, synth_gatemate -luttree): LUT2 stages as in
// cells_sim.v; each stage's inputs are listed lowest index bit first.
const LUT_TREES = {
  CC_L2T4: {
    pins: ['I0', 'I1', 'I2', 'I3'],
    stages: [
      { name: 'L00', param: 'INIT_L00', in: ['I0', 'I1'] },
      { name: 'L01', param: 'INIT_L01', in: ['I2', 'I3'] },
      { name: 'L10', param: 'INIT_L10', in: ['L00', 'L01'] },
    ],
  },
  CC_L2T5: {
    pins: ['I0', 'I1', 'I2', 'I3', 'I4'],
    stages: [
      { name: 'L02', param: 'INIT_L02', in: ['I0', 'I1'] },
      { name: 'L03', param: 'INIT_L03', in: ['I2', 'I3'] },
      { name: 'L11', param: 'INIT_L11', in: ['L02', 'L03'] },
      { name: 'L20', param: 'INIT_L20', in: ['I4', 'L11'] },
    ],
  },
};
// Function of a LUT tree over its pins (pin k = bit k), plus its stages.
function treeBits(cell, tree) {
  const stages = tree.stages.map((s) => ({ ...s, bits: initBits(cell.parameters?.[s.param], 4) }));
  if (stages.some((s) => !s.bits)) return null;
  const bits = [];
  for (let idx = 0; idx < 2 ** tree.pins.length; idx++) {
    const v = {};
    tree.pins.forEach((p, k) => { v[p] = (idx >> k) & 1; });
    let out = 0;
    for (const s of stages) {
      out = s.bits[v[s.in[0]] | (v[s.in[1]] << 1)];
      v[s.name] = out;
    }
    bits.push(out);
  }
  return { bits, stages };
}
// Xilinx LUTs with two outputs: each output reads INIT bits 0 to 2^n - 1
// with its first n inputs (cells_sim.v); CFGLUT5's INIT is only the
// power-up content of a shift register.
const MULTI_LUTS = {
  LUT6_2: [{ out: 'O6', n: 6 }, { out: 'O5', n: 5 }],
  CFGLUT5: [{ out: 'O6', n: 5 }, { out: 'O5', n: 4 }],
};
const MULTI_NOTES = {
  CFGLUT5: 'CFGLUT5: INIT is the power-up content. With CE = 1, each CLK edge shifts '
    + 'CDI into the table (CDO is its top bit), so the function can change at run time.',
};
// Boolean functions in Liberty notation: ! and postfix ' (not), ^ (xor),
// & * or juxtaposition (and), | + (or), constants 0 and 1, in this order of
// precedence. Returns the evaluator (env: pin -> 0/1) and the pins used.
function parseBool(src) {
  const toks = src.match(/[A-Za-z_][\w.[\]]*|[01]|[!'^&*|+()]/g) || [];
  const vars = new Set();
  let i = 0;
  const startsTerm = (t) => t !== undefined && /^[A-Za-z_01(!]/.test(t);
  function unary() {
    let a;
    const t = toks[i++];
    if (t === '!') {
      const x = unary();
      a = (e) => 1 - x(e);
    } else if (t === '(') {
      a = or();
      if (toks[i++] !== ')') throw new Error(`missing ) in ${src}`);
    } else if (t === '0' || t === '1') {
      const v = Number(t);
      a = () => v;
    } else if (t && /^[A-Za-z_]/.test(t)) {
      vars.add(t);
      a = (e) => e[t];
    } else throw new Error(`cannot read ${src}`);
    while (toks[i] === "'") {
      i++;
      const x = a;
      a = (e) => 1 - x(e);
    }
    return a;
  }
  function xor() {
    let a = unary();
    while (toks[i] === '^') {
      i++;
      const l = a;
      const r = unary();
      a = (e) => l(e) ^ r(e);
    }
    return a;
  }
  function and() {
    let a = xor();
    for (;;) {
      if (toks[i] === '&' || toks[i] === '*') i++;
      else if (!startsTerm(toks[i])) break;
      const l = a;
      const r = xor();
      a = (e) => l(e) & r(e);
    }
    return a;
  }
  function or() {
    let a = and();
    while (toks[i] === '|' || toks[i] === '+') {
      i++;
      const l = a;
      const r = and();
      a = (e) => l(e) | r(e);
    }
    return a;
  }
  const ev = or();
  if (i !== toks.length) throw new Error(`cannot read ${src}`);
  return { ev, vars };
}

// Yosys's internal gates (techlibs/common/simcells.v) in the same notation.
const GATE_FUNCS = {
  $_BUF_: 'A', $_NOT_: '!A', $_AND_: 'A&B', $_NAND_: '!(A&B)', $_OR_: 'A|B', $_NOR_: '!(A|B)',
  $_XOR_: 'A^B', $_XNOR_: '!(A^B)', $_ANDNOT_: 'A&!B', $_ORNOT_: 'A|!B',
  $_MUX_: '(A&!S)|(B&S)', $_NMUX_: '!((A&!S)|(B&S))',
  $_AOI3_: '!((A&B)|C)', $_OAI3_: '!((A|B)&C)', $_AOI4_: '!((A&B)|(C&D))', $_OAI4_: '!((A|B)&(C|D))',
};
function cellFunctions(type) {
  const sc = state.stdcells?.[type];
  if (sc) return sc;
  const g = GATE_FUNCS[type];
  return g ? { inputs: ['A', 'B', 'C', 'D', 'S'], outputs: { Y: g } } : null;
}
// One function per connected output whose function depends on input pins
// only (not on a flip-flop's state).
function decodeFunctions(cell, names, fdef) {
  const fs = [];
  for (const [out, fn] of Object.entries(fdef.outputs)) {
    if (!fn || !cell.connections[out]?.length) continue;
    let p;
    try { p = parseBool(fn); } catch (e) { continue; }
    const pins = fdef.inputs.filter((x) => p.vars.has(x));
    if (!pins.length || pins.length !== p.vars.size) continue;
    const bits = [];
    for (let idx = 0; idx < 2 ** pins.length; idx++) {
      const env = {};
      pins.forEach((x, k) => { env[x] = (idx >> k) & 1; });
      bits.push(p.ev(env));
    }
    const f = lutFunction(cell, names, pins, bits, out);
    if (f) {
      f.heading = `${out} = ${fn}`;
      fs.push(f);
    }
  }
  return fs.length ? { ...fs[0], more: fs.slice(1) } : null;
}
function stdcellHtml(sc) {
  const lines = [`library ${sc.lib}${sc.area !== null ? `, area ${sc.area}${sc.lib === 'demo' ? '' : ' µm²'}` : ''}`];
  const st = sc.ff || sc.latch;
  if (st) {
    const [q, qn] = st.vars;
    lines.push(sc.ff ? `flip-flop: stores ${st.next_state} at the rising edge of ${st.clocked_on}`
      : `latch: passes ${st.data_in} while ${st.enable} = 1`);
    if (st.clear) lines.push(`clear (asynchronous, to 0) while ${st.clear}`);
    if (st.preset) lines.push(`preset (asynchronous, to 1) while ${st.preset}`);
    lines.push(`${q} = stored value${qn ? `, ${qn} = its inverse` : ''}`);
  }
  for (const [out, fn] of Object.entries(sc.outputs)) {
    if (fn !== null && (st || !cellFunctionUsable(sc, fn))) lines.push(`${out} = ${fn}`);
    if (sc.three_state?.[out]) lines.push(`${out} is high impedance while ${sc.three_state[out]}`);
  }
  return `<h4>Standard cell</h4><p class="note">${lines.map(esc).join('<br>')}</p>`;
}
function cellFunctionUsable(sc, fn) {
  try { return parseBool(fn).vars.size > 0; } catch (e) { return false; }
}
function decodeLut(cell, names) {
  const fdef = cellFunctions(cell.type);
  if (fdef) return decodeFunctions(cell, names, fdef);
  const multi = MULTI_LUTS[cell.type];
  if (multi) {
    const key = 'INIT';
    const init = cell.parameters?.[key];
    const outs = multi.filter((o) => cell.connections[o.out]?.length);
    const fs = (outs.length ? outs : multi.slice(0, 1)).map((o) => {
      const pins = Array.from({ length: o.n }, (_, i) => `I${i}`);
      const f = lutFunction(cell, names, pins, initBits(init, 2 ** o.n), o.out);
      if (f) f.heading = `${o.out}: INIT[${2 ** o.n - 1}:0] over I0 to I${o.n - 1}`;
      return f;
    });
    if (fs.some((f) => !f)) return null;
    return { ...fs[0], key, init, more: fs.slice(1), note: MULTI_NOTES[cell.type] };
  }
  const tree = LUT_TREES[cell.type];
  if (!tree && !/LUT/.test(cell.type)) return null;
  const dirs = cell.port_directions || {};
  let key = null;
  let pins;
  let bits;
  let stages = null;
  if (tree) {
    pins = tree.pins;
    const t = treeBits(cell, tree);
    if (!t) return null;
    ({ bits, stages } = t);
  } else {
    key = ['LUT_INIT', 'INIT'].find((k) => cell.parameters && k in cell.parameters);
    if (!key) return null;
    pins = Object.keys(cell.connections).filter((p) => LUT_PIN.test(p) && dirs[p] !== 'output').sort(pinOrder);
    bits = initBits(cell.parameters[key], 2 ** pins.length);
  }
  const outPin = Object.keys(cell.connections).find((p) => dirs[p] === 'output' || /^(O|Z|F)$/.test(p));
  const f = lutFunction(cell, names, pins, bits, outPin);
  if (!f) return null;
  f.key = key;
  f.init = key ? cell.parameters[key] : null;
  f.stages = stages;
  f.heading = key ? `Function (${key} = ${paramText(key, f.init)})` : 'Function of the whole tree';
  return f;
}
// The table of one output over its non-constant inputs (bits: index with
// pins[k] as bit k).
function lutFunction(cell, names, pins, bits, outPin) {
  if (!pins.length || !bits || !outPin) return null;
  const inputs = pins.map((pin, i) => {
    const b = (cell.connections[pin] || [])[0];
    // Unconnected tree inputs: the tables do not depend on them.
    if (b === undefined) return { pin, index: i, constant: 0, signal: 'unconnected' };
    const constant = b === '1' ? 1 : (b === '0' || b === 'x' || b === 'z') ? 0 : null;
    return { pin, index: i, bit: b, constant, signal: constant === null ? bitText(names, b) : `'${b}'` };
  });
  const vars = inputs.filter((x) => x.constant === null);
  const table = [];
  for (let m = 0; m < 2 ** vars.length; m++) {
    let idx = 0;
    for (const x of inputs) if (x.constant) idx |= 1 << x.index;
    vars.forEach((v, j) => { if ((m >> j) & 1) idx |= 1 << v.index; });
    table.push(bits[idx]);
  }
  return {
    inputs, vars, table,
    output: {
      pin: outPin, bit: cell.connections[outPin]?.[0],
      signal: cell.connections[outPin]?.length ? bitText(names, cell.connections[outPin][0]) : 'unconnected',
    },
  };
}

const gray = (k) => (k === 0 ? [0] : k === 1 ? [0, 1] : [0, 1, 3, 2]);
const val = (b) => (b === null ? 'x' : String(b));
function varName(v) { return v.signal.startsWith('net ') ? v.pin : v.signal; }

// KV map: column variables are the low ones (v1 v0), rows the high ones.
function kvHtml(f) {
  const k = f.vars.length;
  const cv = f.vars.slice(0, Math.min(2, k));
  const rv = f.vars.slice(cv.length);
  const cols = gray(cv.length);
  const rows = gray(rv.length);
  const code = (n, w) => n.toString(2).padStart(w, '0');
  const cHead = cv.slice().reverse().map(varName).join(' ');
  const rHead = rv.slice().reverse().map(varName).join(' ');
  let h = '<table class="func kv"><tr>'
    + `<th class="axis">${esc(rHead)}${rHead ? ' \\ ' : ''}${esc(cHead)}</th>`
    + cols.map((c) => `<th>${code(c, cv.length)}</th>`).join('') + '</tr>';
  for (const r of rows) {
    h += `<tr><th>${rv.length ? code(r, rv.length) : ''}</th>`;
    for (const c of cols) {
      const v = f.table[(r << cv.length) | c];
      h += `<td class="${v === 1 ? 'one' : ''}">${val(v)}</td>`;
    }
    h += '</tr>';
  }
  return `${h}</table>`;
}

function ttHtml(f) {
  const vs = f.vars.slice().reverse();
  let h = '<table class="func tt"><tr>'
    + vs.map((v) => `<th class="axis">${esc(varName(v))}</th>`).join('')
    + `<th class="axis">${esc(f.output.signal.startsWith('net ') ? f.output.pin : f.output.signal)}</th></tr>`;
  f.table.forEach((v, m) => {
    // Variable j of f.vars is bit j of the row number m.
    h += '<tr>' + vs.map((x) => `<td>${(m >> f.vars.indexOf(x)) & 1}</td>`).join('')
      + `<td class="${v === 1 ? 'one' : ''}">${val(v)}</td></tr>`;
  });
  return `${h}</table>`;
}

// One LUT2 stage of a tree: 2x2 KV map or 4-row truth table.
function stageHtml(s, label) {
  const [a, b] = s.in.map(label);
  if (lutView === 'kv') {
    return `<table class="func kv"><tr><th class="axis">${esc(b)} \\ ${esc(a)}</th><th>0</th><th>1</th></tr>`
      + [0, 1].map((r) => `<tr><th>${r}</th>${[0, 1].map((c) => {
        const v = s.bits[c | (r << 1)];
        return `<td class="${v === 1 ? 'one' : ''}">${val(v)}</td>`;
      }).join('')}</tr>`).join('') + '</table>';
  }
  return `<table class="func tt"><tr><th class="axis">${esc(b)}</th><th class="axis">${esc(a)}</th><th class="axis">${s.name}</th></tr>`
    + [0, 1, 2, 3].map((m) => `<tr><td>${(m >> 1) & 1}</td><td>${m & 1}</td>`
      + `<td class="${s.bits[m] === 1 ? 'one' : ''}">${val(s.bits[m])}</td></tr>`).join('') + '</table>';
}
function treeHtml(f) {
  const byPin = Object.fromEntries(f.inputs.map((x) => [x.pin, x]));
  const label = (n) => {
    const x = byPin[n];
    if (!x) return n;
    return x.constant === null && !x.signal.startsWith('net ') ? `${x.pin} (${x.signal})` : x.pin;
  };
  let h = '<h4>LUT tree (LUT2 stages)</h4><div class="stages">';
  for (const s of f.stages) {
    h += `<div class="stage"><div>${s.name} = f(${esc(s.in.map(label).join(', '))})`
      + `${s === f.stages[f.stages.length - 1] ? ` → ${esc(f.output.pin)}` : ''}</div>${stageHtml(s, label)}</div>`;
  }
  return `${h}</div>`;
}

function lutHtml(f) {
  let h = [f, ...(f.more || [])].map((g, i) => funcHtml(g, i === 0)).join('');
  if (f.stages) h += treeHtml(f);
  if (f.note) h += `<p class="note">${esc(f.note)}</p>`;
  return h;
}
// One output's function; the KV/truth table switch goes with the first.
function funcHtml(f, buttons) {
  const k = f.vars.length;
  const useKv = lutView === 'kv' && k >= 1 && k <= 4;
  const notes = [];
  for (const x of f.inputs) {
    if (x.signal === 'unconnected') notes.push(`${x.pin} unconnected (left out)`);
    else if (x.constant !== null) notes.push(`${x.pin} = ${x.signal} (constant, left out)`);
    else if (x.signal.startsWith('net ')) notes.push(`${x.pin} = ${x.signal} (internal)`);
    else notes.push(`${x.pin} = ${x.signal}`);
  }
  notes.push(`${f.output.pin} = ${f.output.signal}`);
  let h = `<h4>${esc(f.heading)}</h4>`;
  if (k === 0) return `${h}<p>${esc(f.output.pin)} = ${val(f.table[0])} (all inputs constant)</p>`;
  if (buttons) {
    h += '<div class="lutview"><button data-view="kv" class="' + (lutView === 'kv' ? 'on' : '') + '">KV map</button> '
      + '<button data-view="tt" class="' + (lutView === 'tt' ? 'on' : '') + '">truth table</button></div>';
  }
  h += useKv ? kvHtml(f) : ttHtml(f);
  if (lutView === 'kv' && k > 4) h += '<p class="note">KV maps up to 4 variables: truth table shown.</p>';
  h += `<p class="note">${notes.map(esc).join('<br>')}</p>`;
  return h;
}

function cellInfo(name) {
  const d = state.drawn;
  if (!d) return null;
  const module = d.netlist.modules[d.top];
  const names = signalNames(module);
  const cell = module.cells?.[name];
  if (cell) return { name, cell, names, lut: decodeLut(cell, names) };
  const port = module.ports?.[name];
  if (port) return { name, port, names };
  return null;
}

function showDetails(info) {
  const { name, names } = info;
  let h = '';
  if (info.port) {
    $('d-title').textContent = `${info.port.direction} port ${name}`;
    h += `<table class="props"><tr><td>width</td><td>${info.port.bits.length}</td></tr></table>`;
  } else {
    const c = info.cell;
    $('d-title').textContent = c.type.replace(/^\$/, '$');
    h += `<table class="props"><tr><td>cell</td><td>${esc(name)}</td></tr>`;
    for (const [p, v] of Object.entries(c.parameters || {})) h += `<tr><td>${esc(p)}</td><td>${esc(paramText(p, v))}</td></tr>`;
    h += '</table><h4>Connections</h4><table class="props">';
    for (const [pin, bits] of Object.entries(c.connections || {})) {
      const dir = c.port_directions?.[pin];
      h += `<tr><td>${esc(pin)}${dir ? ` (${dir === 'input' ? 'in' : dir === 'output' ? 'out' : dir})` : ''}</td><td>${esc(bitsText(names, bits))}</td></tr>`;
    }
    h += '</table>';
    const sc = state.stdcells?.[c.type];
    if (sc) h += stdcellHtml(sc);
    if (info.lut) h += lutHtml(info.lut);
  }
  $('d-body').innerHTML = h;
  $('details').hidden = false;
  for (const b of $('d-body').querySelectorAll('.lutview button')) {
    b.onclick = () => {
      lutView = b.dataset.view;
      try { localStorage.setItem('vhdl-schematic-lutview', lutView); } catch (e) { /* no storage */ }
      showDetails(info);
    };
  }
}

function select(el) {
  for (const g of $('view').querySelectorAll('g.selected')) g.classList.remove('selected');
  sel.id = null;
  sel.info = null;
  if (!el) { $('details').hidden = true; return; }
  const info = cellInfo(el.id.slice('cell_'.length));
  if (!info) { $('details').hidden = true; return; }
  el.classList.add('selected');
  sel.id = el.id;
  sel.info = info;
  showDetails(info);
}
function clickAt(target) {
  const el = target instanceof Element ? target.closest('g[id^="cell_"]') : null;
  select(el && $('view').contains(el) ? el : null);
}
$('d-close').onclick = () => select(null);
document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && !$('details').hidden) select(null); });
state.select = (name) => {
  const el = [...$('view').querySelectorAll('g[id^="cell_"]')].find((g) => g.id === `cell_${name}`);
  select(el || null);
  return sel.info;
};
state.selection = () => sel.info;
state.lutTable = () => sel.info?.lut || null;
// For tests: decoded functions of all LUT-like cells.
state.lutDetails = () => {
  const d = state.drawn;
  if (!d) return [];
  const module = d.netlist.modules[d.top];
  const names = signalNames(module);
  return Object.entries(module.cells || {}).map(([n, c]) => ({ name: n, type: c.type, f: decodeLut(c, names) }))
    .filter((x) => x.f);
};
// For tests: every LUT-like cell of the drawn netlist and whether it decodes.
state.luts = () => {
  const d = state.drawn;
  if (!d) return [];
  const module = d.netlist.modules[d.top];
  const names = signalNames(module);
  return Object.entries(module.cells || {}).filter(([, c]) => /LUT|L2T/.test(c.type))
    .map(([n, c]) => ({ name: n, type: c.type, decoded: !!decodeLut(c, names) }));
};

$('zoom-in').onclick = () => zoom(1.25);
$('zoom-out').onclick = () => zoom(1 / 1.25);
$('fit').onclick = fit;

function download(id, text, type) {
  const a = $(id);
  if (a.href) URL.revokeObjectURL(a.href);
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.hidden = false;
}

// Colour schemes: skins made by make-skins.py from netlistsvg's skin.
const skins = {};
function currentSkin() { return skins[$('skin').value] || netlistsvg.digitalSkin; }

// Draw a Yosys JSON netlist with the current skin. keepView: same zoom and
// position as before (redraw after a skin change).
async function draw(json, keepView) {
  const t1 = performance.now();
  const netlist = JSON.parse(json);
  // Yosys writes attribute values as bit strings ("000...1"); the schema of
  // netlistsvg 1.0.2 wants the top attribute as the number 0 or 1.
  // $scopeinfo cells (left by flatten, no ports) would only add labels.
  for (const m of Object.values(netlist.modules)) {
    if (typeof m.attributes?.top === 'string') m.attributes.top = parseInt(m.attributes.top, 2);
    for (const [name, cell] of Object.entries(m.cells || {})) {
      if (cell.type === '$scopeinfo') delete m.cells[name];
    }
  }
  // netlistsvg draws only the top module, but its browser bundle validates
  // every module: give it just the top one (vendor flows bring library and
  // helper modules), with high-impedance bits shown as x (its schema knows
  // only 0, 1 and x). The JSON download keeps the complete netlist.
  const topName = Object.keys(netlist.modules).find((m) => netlist.modules[m].attributes?.top)
    || Object.keys(netlist.modules)[0];
  const topModule = netlist.modules[topName];
  for (const cell of Object.values(topModule.cells || {})) {
    for (const bits of Object.values(cell.connections || {})) {
      bits.forEach((b, i) => { if (b === 'z') bits[i] = 'x'; });
    }
    // Cells mapped from a Liberty file come without port directions, which
    // netlistsvg needs to draw ports and wires: take them from the library.
    const sc = state.stdcells?.[cell.type];
    if (sc && !cell.port_directions) {
      cell.port_directions = {};
      for (const p of Object.keys(cell.connections || {})) {
        cell.port_directions[p] = sc.inputs.includes(p) ? 'input' : p in sc.outputs ? 'output' : 'inout';
      }
    }
  }
  // render() logs layout errors and then resolves without a result.
  // netlistsvg changes the netlist it draws (constants become nets of its
  // own): it gets a copy, the details panel keeps the original.
  const drawn = structuredClone({ modules: { [topName]: topModule } });
  // Standard cells are drawn with their short name (a21oi_1 for
  // sky130_fd_sc_hd__a21oi_1); the skin knows them by it.
  for (const c of Object.values(drawn.modules[topName].cells || {})) {
    const sc = state.stdcells?.[c.type];
    if (sc) c.type = sc.short;
  }
  const rendered = await netlistsvg.render(currentSkin(), drawn);
  // netlistsvg replaced constant bits in its copy by nets of its own (drawn
  // from constant cells): their values, for the values on the schematic.
  const constBits = new Map();
  const drawnTop = drawn.modules[topName];
  const pairs = [
    ...Object.entries(topModule.cells || {}).flatMap(([n, c]) => Object.entries(c.connections || {})
      .map(([p, bits]) => [bits, drawnTop.cells?.[n]?.connections?.[p]])),
    ...Object.entries(topModule.ports || {}).map(([n, p]) => [p.bits, drawnTop.ports?.[n]?.bits]),
  ];
  for (const [orig, copy] of pairs) {
    if (!copy) continue;
    orig.forEach((b, i) => { if ((b === '0' || b === '1') && typeof copy[i] === 'number') constBits.set(copy[i], b); });
  }
  // The skin's aliases (primitive names per template) are copied into every
  // cell: not needed in the drawing.
  const svgText = typeof rendered === 'string' ? rendered.replace(/<s:alias\b[^>]*\/>\s*/g, '') : rendered;
  if (typeof svgText !== 'string') throw new Error('netlistsvg could not lay out this netlist (see the browser console)');
  const drawMs = performance.now() - t1;
  $('view').innerHTML = svgText;
  view.svg = $('view').querySelector('svg');
  state.drawn = { netlist, top: topName, fns: new Map(), constBits };
  annotateSchematic();
  // Keep the selection across a redraw (colour switch), else close it.
  const again = keepView && sel.id ? [...$('view').querySelectorAll('g[id^="cell_"]')].find((g) => g.id === sel.id) : null;
  select(again || null);
  if (keepView) applyTransform(); else fit();
  download('dl-svg', svgText, 'image/svg+xml');
  const cells = Object.keys(topModule.cells).length;
  $('info').textContent = `${topName}: ${cells} cells`;
  return { svg: svgText, top: topName, cells, drawMs };
}

$('skin').onchange = async () => {
  try { localStorage.setItem('vhdl-schematic-skin', $('skin').value); } catch (e) { /* no storage */ }
  if (state.netlistJson) {
    try { state.redraw = await draw(state.netlistJson, true); } catch (e) { setStatus(`drawing failed: ${e}`, true); }
  }
};

async function show() {
  if (!state.ready) return null;
  $('run').disabled = true;
  const top = $('top').value.trim();
  const extra = $('extra').value.trim().replace(/;\s*$/, '');
  const target = TARGETS[$('target').value] || TARGETS.rtl;
  if (target.binary === 'targets') {
    try {
      await loadTargets();
    } catch (e) {
      setStatus(`cannot load the synthesis targets: ${e.message}`, true);
      $('run').disabled = false;
      const result = { status: 'no targets', error: String(e), svg: null };
      state.last = result;
      return result;
    }
  }
  const ghdl = `ghdl --std=${$('std').value}${$('synopsys').checked ? ' -fsynopsys' : ''} design.vhd -e${top ? ` ${top}` : ''}`;
  const topArg = top ? ` -top ${top}` : '';
  const step = !target.cmd ? 'proc'
    : target.cmd.includes('{top}') ? target.cmd.replace('{top}', topArg) : `${target.cmd}${topArg}`;
  const script = [ghdl, top ? `hierarchy -top ${top}` : 'hierarchy -auto-top', step, extra,
    'write_json netlist.json'].filter(Boolean).join('; ');
  $('script').textContent = `yosys -p "${script}"`;
  setStatus('synthesizing…');
  const t0 = performance.now();
  const r = await yosys(target.binary, ['-p', script], { 'design.vhd': getCode() }, ['netlist.json']);
  const tYosys = performance.now() - t0;
  $('log').textContent = r.error || r.stdout + r.stderr;
  // GHDL's messages for the design, as marks in the editor.
  state.messages = VhdlEditor.parseMessages(`${r.stdout || ''}${r.stderr || ''}`, 'design.vhd');
  VhdlEditor.showMessages(editor, state.messages);
  const firstError = state.messages.find((m) => m.severity === 'error');
  state.jump = firstError ? { tab: 'design', msg: firstError } : null;
  const result = { status: r.status, yosysMs: tYosys, error: r.error, svg: null };
  state.last = result;
  state.runs++;
  const json = r.outputs && r.outputs['netlist.json'];
  if (r.status !== 0 || !json) {
    const msg = (r.error || (r.stderr || '').split('\n').find((l) => /error|ERROR/.test(l))
      || `exit ${r.status}`).trim();
    setStatus(`failed: ${msg}`, true);
    if (firstError) $('status').classList.add('jump');
    $('logbox').open = true;
    $('run').disabled = false;
    return result;
  }
  try {
    showPane('schematic');
    state.drawnCode = getCode();
    const d = await draw(json, false);
    download('dl-json', json, 'application/json');
    state.netlistJson = json;
    const warnings = state.messages.filter((m) => m.severity === 'warning').length;
    setStatus(`done: GHDL + Yosys ${(tYosys / 1000).toFixed(2)} s, drawing ${(d.drawMs / 1000).toFixed(2)} s`
      + (warnings ? `, ${warnings} warning${warnings > 1 ? 's' : ''} (marked in the editor)` : ''));
    Object.assign(result, d);
  } catch (e) {
    setStatus(`drawing failed: ${e}`, true);
    result.error = String(e);
  }
  $('run').disabled = false;
  return result;
}

$('run').onclick = show;
state.show = show;
// A failure in the status line: click to go to the first error.
$('status').onclick = () => {
  const j = state.jump;
  if (!j || !$('status').classList.contains('jump')) return;
  showTab(j.tab);
  VhdlEditor.jumpTo(j.tab === 'design' ? editor : tbEditor, j.msg);
};

// Right side: the schematic (with the waveform panel below it after a
// simulation) or the waveforms in Surfer.
function showPane(name) {
  const wave = name === 'wave';
  $('viewbox').hidden = wave;
  $('wavepanel').hidden = wave || !state.fst;
  $('schematic-tools').hidden = wave;
  $('wave').hidden = !wave;
  $('wave-tools').hidden = !wave;
  $('pane-schematic').classList.toggle('on', !wave);
  $('pane-wave').classList.toggle('on', wave);
  state.pane = name;
  if (wave && state.wave && surferWave !== state.wave) {
    surferWave = state.wave;
    state.surferShown = showWave(state.wave, state.waveTop).catch((e) => {
      $('wave-hint').textContent = `The waveform viewer did not start (${e.message}); the FST file is in the toolbar.`;
      throw e;
    });
  }
}
let surferWave = null;
$('pane-schematic').onclick = () => showPane('schematic');
$('pane-wave').onclick = () => showPane('wave');
state.showPane = showPane;

// Simulation: GHDL for the browser (emscripten build of the same GHDL,
// --interp) in a worker of its own, loaded on first use from sim/ next to
// the page. A run analyses design.vhd and testbench.vhd, then elaborates
// and runs the testbench's last entity with FST output (the interpreter
// writes no VCD or GHW). A run that takes too long ends the worker.
state.simTimeoutMs = 30000;
let simAssets = null;
let sim = null;
async function loadSim() {
  if (!simAssets) {
    if (location.protocol === 'file:') {
      throw new Error('the simulator is a separate file that the browser does not load '
        + 'for a page opened from disk: use the hosted page or any web server');
    }
    const [glue, wasm, code, data] = await Promise.all([fetchGz('sim/ghdl-sim.js.gz'),
      fetchGz('sim/ghdl-sim.wasm.gz', 'the simulator'), unpack('simworker-b64'), unpack('data-tar-b64')]);
    simAssets = { glue, wasm, code, data };
  }
  if (!sim) {
    const url = URL.createObjectURL(new Blob([simAssets.glue, '\n', simAssets.code], { type: 'text/javascript' }));
    const s = { worker: new Worker(url), pending: new Map(), nextId: 1 };
    s.worker.onmessage = (ev) => {
      const done = s.pending.get(ev.data.id);
      s.pending.delete(ev.data.id);
      if (done) done(ev.data);
    };
    sim = s;
    const r = await simRequest({ type: 'init', wasm: simAssets.wasm.slice(0), data: simAssets.data.slice(0) });
    if (r.error) { sim = null; throw new Error(r.error); }
  }
}
function simRequest(msg, timeoutMs = 0) {
  const s = sim;
  const id = s.nextId++;
  return new Promise((resolve, reject) => {
    let timer = null;
    s.pending.set(id, (r) => { clearTimeout(timer); resolve(r); });
    if (timeoutMs) {
      timer = setTimeout(() => {
        s.worker.terminate();
        if (sim === s) sim = null;
        reject(new Error(`stopped after ${timeoutMs / 1000} s`));
      }, timeoutMs);
    }
    s.worker.postMessage({ ...msg, id });
  });
}

const STOP_TIME = /^\d+(\.\d+)?(fs|ps|ns|us|ms|sec)$/;
async function simulate() {
  if (!state.ready || $('simulate').disabled) return null;
  const result = { status: null, error: null, wave: null };
  const fail = (text, extra = {}) => {
    setStatus(text, true);
    Object.assign(result, { error: text }, extra);
    state.lastSim = result;
    $('simulate').disabled = false;
    $('run').disabled = false;
    return result;
  };
  $('simulate').disabled = true;
  $('run').disabled = true;
  const tb = VhdlEditor.getText(tbEditor);
  const entities = [...tb.matchAll(/^\s*entity\s+(\w+)\s+is\b/gim)];
  if (!entities.length) return fail('the testbench needs an entity (the last one in testbench.vhd is simulated)');
  const top = entities[entities.length - 1][1];
  const stop = $('stop').value.replace(/\s+/g, '');
  if (stop && !STOP_TIME.test(stop)) return fail(`stop time "${$('stop').value}": a number and fs, ps, ns, us, ms or sec`);
  try {
    setStatus('loading the simulator…');
    await loadSim();
  } catch (e) {
    return fail(`cannot load the simulator: ${e.message}`);
  }
  const opts = [`--std=${$('std').value}`, ...($('synopsys').checked ? ['-fsynopsys'] : [])];
  const enc = new TextEncoder();
  const files = { 'design.vhd': enc.encode(getCode()), 'testbench.vhd': enc.encode(tb) };
  const t0 = performance.now();
  // Time resolution: the coarsest the design's time values allow (ns for
  // typical testbenches), so the waveform's time axis is in that unit too.
  const runArgs = ['--elab-run', ...opts, '--time-resolution=auto', top, '--fst=wave.fst',
    ...(stop ? [`--stop-time=${stop}`] : [])];
  $('script').textContent = `ghdl -a ${opts.join(' ')} design.vhd testbench.vhd\nghdl ${runArgs.join(' ')}`;
  let log = '';
  let a;
  let r = null;
  try {
    setStatus('analysing…');
    a = await simRequest({ type: 'run', args: ['-a', ...opts, 'design.vhd', 'testbench.vhd'], files }, state.simTimeoutMs);
    log += a.output + (a.error ? `\n${a.error}` : '');
    if (a.status === 0) {
      setStatus('simulating…');
      r = await simRequest({ type: 'run', args: runArgs, files: a.files }, state.simTimeoutMs);
      log += (log ? '\n' : '') + r.output + (r.error ? `\n${r.error}` : '');
    }
  } catch (e) {
    $('log').textContent = log;
    return fail(`simulation ${e.message}: set a stop time, or end the testbench with std.env.finish`, { timeout: true });
  }
  const ms = performance.now() - t0;
  $('log').textContent = log;
  // Messages of GHDL and of the testbench (report, assert) as marks.
  const dm = VhdlEditor.parseMessages(log, 'design.vhd');
  const tm = VhdlEditor.parseMessages(log, 'testbench.vhd');
  VhdlEditor.showMessages(editor, dm);
  VhdlEditor.showMessages(tbEditor, tm);
  const firstError = dm.find((m) => m.severity === 'error') || tm.find((m) => m.severity === 'error');
  state.jump = firstError ? { tab: dm.includes(firstError) ? 'design' : 'testbench', msg: firstError } : null;
  const reports = tm.filter((m) => m.time !== undefined).length + dm.filter((m) => m.time !== undefined).length;
  const errors = [...dm, ...tm].filter((m) => m.severity === 'error').length;
  const stage = a.status !== 0 ? 'analysis' : 'simulation';
  const status = a.status !== 0 ? a.status : r.status;
  const wave = r?.files?.['wave.fst'];
  Object.assign(result, { status, stage, ms, reports, errors, top, log });
  if (status !== 0 && !(wave && wave.length)) {
    const line = log.split('\n').find((l) => /error|failure/i.test(l)) || `exit ${status}`;
    $('logbox').open = true;
    const res = fail(`${stage} failed: ${line.trim()}`);
    if (firstError) $('status').classList.add('jump');
    return res;
  }
  const end = /simulation (?:finished|stopped)[^@\n]*@(\S+)/.exec(log);
  const simStatus = () => {
    setStatus(`simulated${end ? ` to ${end[1]}` : ''} in ${(ms / 1000).toFixed(2)} s`
      + (reports ? `, ${reports} report${reports > 1 ? 's' : ''}` : '')
      + (errors ? `, ${errors} error${errors > 1 ? 's' : ''} (marked in the editor)` : ''), errors > 0);
    if (firstError) $('status').classList.add('jump');
  };
  simStatus();
  result.wave = wave;
  state.wave = wave;
  state.waveTop = top;
  download('dl-fst', wave, 'application/octet-stream');
  $('wave-info').textContent = `${top}${end ? `, 0 to ${end[1]}` : ''}`;
  state.lastSim = result;
  try {
    state.fst = await Fst.read(wave);
    result.signals = state.fst.signals.length - 1;
  } catch (e) {
    result.error = `cannot read the waveform: ${e.message}`;
    setStatus(result.error, true);
  }
  $('simulate').disabled = false;
  $('run').disabled = false;
  if (state.fst) {
    if (state.pane === 'wave') showPane('wave');
    else showPane('schematic');
    waveView.load(state.fst);
    // Values on the schematic need the schematic of this design.
    if (!state.drawn || state.drawnCode !== getCode()) {
      // The schematic's run sets its own status: the simulation's comes back.
      const jump = state.jump;
      await show();
      state.jump = jump;
      simStatus();
    }
    annotateSchematic();
  }
  return result;
}
$('simulate').onclick = simulate;
state.simulate = simulate;

// Waveform viewer: Surfer's web build in an iframe (surfer/index.html next
// to the page), loaded on first use; it gets the FST data and the commands
// to show the testbench's signals.
let surferFrame = null;
const SURFER_START_MS = 60000;
function loadSurfer() {
  if (!surferFrame) {
    surferFrame = new Promise((resolve, reject) => {
      const f = document.createElement('iframe');
      f.title = 'waveform viewer (Surfer)';
      // Without an answer (e.g. a script the server did not deliver) give up.
      const timer = setTimeout(() => reject(new Error('no answer from surfer/index.html')), SURFER_START_MS);
      const onMessage = (ev) => {
        if (ev.source !== f.contentWindow) return;
        clearTimeout(timer);
        window.removeEventListener('message', onMessage);
        if (ev.data?.type === 'surfer-ready') resolve(f);
        else reject(new Error(ev.data?.error || 'Surfer did not start'));
      };
      window.addEventListener('message', onMessage);
      f.src = 'surfer/index.html';
      $('wave').append(f);
    }).catch((e) => {
      $('wave').querySelector('iframe')?.remove();
      surferFrame = null;
      throw e;
    });
  }
  return surferFrame;
}
// The same testbench again keeps the signals shown (also those added by
// hand); a new one shows the signals of its top level.
let waveTop = null;
async function showWave(data, top) {
  const f = await loadSurfer();
  $('wave-hint').hidden = true;
  const keep = top === waveTop;
  waveTop = top;
  f.contentWindow.postMessage({
    type: 'load', data, keep, commands: keep ? 'zoom_fit\n' : `scope_add ${top}\nzoom_fit\n`,
  }, location.origin);
  return true;
}

$('sources').onclick = async (ev) => {
  ev.preventDefault();
  const data = await unpack('sources-b64').catch(() => null);
  if (!data) return;
  // Offer the archive itself (gzip again would be redundant: the embedded
  // copy is gzip, unpack() returns the tar).
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([data], { type: 'application/x-tar' }));
  a.download = 'vhdl-schematic-sources.tar';
  a.click();
};

// Waveform panel (wave.js, a canvas viewer of the FST read by fst.js) below
// the schematic; its cursor time sets the values shown in the schematic.
let waveView = null;
function initWaveView() {
  waveView = WaveView.create($('waveview'), { onCursor: () => annotateSchematic() });
  $('wv-prev').onclick = () => waveView.step(-1);
  $('wv-next').onclick = () => waveView.step(1);
  $('wv-zoom-in').onclick = () => waveView.zoom(1.5);
  $('wv-zoom-out').onclick = () => waveView.zoom(1 / 1.5);
  $('wv-fit').onclick = () => waveView.fit();
  $('wv-radix').onchange = () => { waveView.setRadix($('wv-radix').value); annotateSchematic(); };
  $('wv-values').onchange = () => annotateSchematic();
  // Divider between schematic and waveforms.
  $('wave-split').onpointerdown = (ev) => {
    const panel = $('wavepanel');
    const total = panel.parentElement.getBoundingClientRect();
    const move = (e) => {
      const h = Math.min(Math.max(total.bottom - e.clientY, 90), total.height - 120);
      panel.style.height = `${h}px`;
    };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    ev.preventDefault();
  };
  state.waveView = waveView;
}

// Values on the schematic at the waveform cursor. Named nets of the drawn
// top module take their values from the simulation (the FST scope of an
// instance of that entity, names matched without case; "a.b" goes into
// sub-scopes); the other nets are computed from the cells (Yosys's word-level
// cells, gates, LUTs and standard cells), as far as their inputs are known.
const LOGIC = (c) => (c === '1' || c === 'H' || c === 'h' ? '1' : c === '0' || c === 'L' || c === 'l' ? '0'
  : c === 'Z' || c === 'z' ? 'z' : 'x');
function simScopeOf(entity) {
  const want = entity.replace(/^\\/, '').toLowerCase();
  let found = null;
  (function walk(scopes) {
    for (const s of scopes) {
      if (!found && (s.component || '').toLowerCase() === want) found = s;
      walk(s.scopes);
    }
  })(state.fst.scopes);
  return found;
}
function simVar(scope, name) {
  const parts = name.toLowerCase().split('.');
  let sc = scope;
  for (const p of parts.slice(0, -1)) {
    sc = sc.scopes.find((s) => s.name.toLowerCase() === p);
    if (!sc) return null;
  }
  const last = parts[parts.length - 1];
  return sc.vars.find((v) => v.name.replace(/\[.*$/, '').toLowerCase() === last) || null;
}
function namedBits(module, scope, t) {
  const val = new Map();
  for (const [name, n] of Object.entries(module.netnames || {})) {
    if (n.hide_name) continue;
    const v = simVar(scope, name);
    if (!v || [3, 4, 13, 29].includes(v.type)) continue;
    const raw = waveView.valueAt(v.handle, t);
    if (raw === undefined) continue;
    // An enumeration is its index in GHDL's binary encoding; a state
    // register that synthesis re-encoded (e.g. one-hot) has another width.
    if (v.enumTable && n.bits.length !== Math.max(1, Math.ceil(Math.log2(v.enumTable.map.size)))) continue;
    // The rightmost character is bit 0 (also for enumerations: the index).
    n.bits.forEach((b, i) => {
      const c = raw[raw.length - 1 - i];
      if (typeof b === 'number' && c !== undefined) val.set(b, LOGIC(c));
    });
  }
  return val;
}

const P = (c, k) => {
  const v = c.parameters?.[k];
  return typeof v === 'string' && /^[01]+$/.test(v) ? parseInt(v, 2) : Number(v) || 0;
};
function toBig(vs, signed) {
  if (vs.some((v) => v !== '0' && v !== '1')) return null;
  let n = 0n;
  for (let i = vs.length - 1; i >= 0; i--) n = (n << 1n) | (vs[i] === '1' ? 1n : 0n);
  if (signed && vs.length && vs[vs.length - 1] === '1') n -= 1n << BigInt(vs.length);
  return n;
}
const fromBig = (n, w) => Array.from({ length: w }, (_, i) => (((n >> BigInt(i)) & 1n) ? '1' : '0'));
const extend = (vs, w, signed) => Array.from({ length: w }, (_, i) => (i < vs.length ? vs[i] : signed && vs.length ? vs[vs.length - 1] : '0'));
const AND3 = (a, b) => (a === '0' || b === '0' ? '0' : a === '1' && b === '1' ? '1' : 'x');
const OR3 = (a, b) => (a === '1' || b === '1' ? '1' : a === '0' && b === '0' ? '0' : 'x');
const XOR3 = (a, b) => (a === 'x' || a === 'z' || b === 'x' || b === 'z' ? 'x' : a === b ? '0' : '1');
const NOT3 = (a) => (a === '0' ? '1' : a === '1' ? '0' : 'x');
// Output bits of a word-level cell, or null when it cannot be computed.
function evalWordCell(c, get) {
  const port = (p) => {
    const vs = (c.connections[p] || []).map(get);
    return vs.some((v) => v === undefined) ? undefined : vs;
  };
  const y = c.connections.Y;
  if (!y) return null;
  const yw = y.length;
  const sa = !!P(c, 'A_SIGNED');
  const sb = !!P(c, 'B_SIGNED');
  const A = port('A');
  if (A === undefined) return null;
  const T = c.type;
  const reduce = (vs, f, init) => vs.reduce(f, init);
  const bool = (vs) => reduce(vs, OR3, '0');
  const one = (v) => extend([v], yw, false);
  if (T === '$not') return extend(A, yw, sa).map(NOT3);
  if (T === '$pos') return extend(A, yw, sa);
  if (T === '$reduce_and') return one(reduce(A, AND3, '1'));
  if (T === '$reduce_or' || T === '$reduce_bool') return one(bool(A));
  if (T === '$reduce_xor') return one(reduce(A, XOR3, '0'));
  if (T === '$reduce_xnor') return one(NOT3(reduce(A, XOR3, '0')));
  if (T === '$logic_not') return one(NOT3(bool(A)));
  if (T === '$neg') {
    const a = toBig(A, sa);
    return a === null ? Array(yw).fill('x') : fromBig(-a, yw);
  }
  if (T === '$mux') {
    const B = port('B');
    const S = port('S');
    if (B === undefined || S === undefined) return null;
    if (S[0] === '1') return B;
    if (S[0] === '0') return A;
    return A.map((v, i) => (v === B[i] ? v : 'x'));
  }
  if (T === '$pmux') {
    const B = port('B');
    const S = port('S');
    if (B === undefined || S === undefined) return null;
    if (S.some((v) => v !== '0' && v !== '1')) return Array(yw).fill('x');
    const on = S.map((v, i) => (v === '1' ? i : -1)).filter((i) => i >= 0);
    if (!on.length) return A;
    if (on.length > 1) return Array(yw).fill('x');
    return B.slice(on[0] * yw, (on[0] + 1) * yw);
  }
  const B = port('B');
  if (B === undefined) return null;
  if (['$and', '$or', '$xor', '$xnor'].includes(T)) {
    const a = extend(A, yw, sa);
    const b = extend(B, yw, sb);
    const f = { $and: AND3, $or: OR3, $xor: XOR3, $xnor: (p, q) => NOT3(XOR3(p, q)) }[T];
    return a.map((v, i) => f(v, b[i]));
  }
  if (T === '$logic_and') return one(AND3(bool(A), bool(B)));
  if (T === '$logic_or') return one(OR3(bool(A), bool(B)));
  const signed = sa && sb;
  const a = toBig(A, signed);
  const b = toBig(B, T.startsWith('$sh') || T.startsWith('$ssh') ? false : signed);
  if (a === null || b === null) return Array(yw).fill('x');
  const cmp = { $eq: a === b, $ne: a !== b, $eqx: a === b, $nex: a !== b, $lt: a < b, $le: a <= b, $gt: a > b, $ge: a >= b };
  if (T in cmp) return one(cmp[T] ? '1' : '0');
  const ops = {
    $add: () => a + b, $sub: () => a - b, $mul: () => a * b,
    $div: () => (b ? a / b : null), $mod: () => (b ? a % b : null),
    $shl: () => a << b, $sshl: () => a << b,
    $shr: () => toBig(A, false) >> b, $sshr: () => toBig(A, sa) >> b,
  };
  if (!(T in ops)) return null;
  const r = ops[T]();
  return r === null ? Array(yw).fill('x') : fromBig(r, yw);
}
// Carry primitives of the FPGA flows (as in Yosys's cells_sim.v).
const CARRY_CELLS = {
  SB_CARRY: (g) => ({ CO: [OR3(AND3(g('I0'), g('I1')), AND3(OR3(g('I0'), g('I1')), g('CI')))] }),
  CC_ADDF: (g) => ({
    S: [XOR3(XOR3(g('A'), g('B')), g('CI'))],
    CO: [OR3(OR3(AND3(g('A'), g('B')), AND3(g('A'), g('CI'))), AND3(g('B'), g('CI')))],
  }),
  CARRY4: (g, port) => {
    const S = port('S');
    const DI = port('DI');
    let c = OR3(g('CI'), g('CYINIT'));
    const O = [];
    const CO = [];
    for (let i = 0; i < 4; i++) {
      O.push(XOR3(S[i], c));
      c = S[i] === '1' ? c : S[i] === '0' ? DI[i] : (c === DI[i] ? c : 'x');
      CO.push(c);
    }
    return { O, CO };
  },
};
function evalCarryCell(c, get) {
  const f = CARRY_CELLS[c.type];
  if (!f) return null;
  const port = (p) => (c.connections[p] || []).map(get);
  const ins = Object.entries(c.connections).filter(([p]) => c.port_directions?.[p] === 'input' || ['I0', 'I1', 'CI', 'A', 'B', 'CYINIT', 'S', 'DI'].includes(p));
  if (ins.some(([, bits]) => bits.some((b) => get(b) === undefined))) return null;
  const g = (p) => { const b = c.connections[p]?.[0]; return b === undefined ? '0' : get(b); };
  return f(g, port);
}
// Values of all bits that can be known: named ones, then computed ones.
function schematicBits(module, named) {
  const val = new Map([...(state.drawn.constBits || []), ...named]);
  const get = (b) => (typeof b === 'string' ? (b === '0' || b === '1' ? b : 'x') : val.get(b));
  const fns = state.drawn.fns;
  const cells = Object.values(module.cells || {});
  for (let pass = 0; pass < 64; pass++) {
    let changed = false;
    const set = (b, v) => {
      if (typeof b === 'number' && !val.has(b) && v !== undefined) { val.set(b, v); changed = true; }
    };
    for (const c of cells) {
      if (!fns.has(c)) fns.set(c, decodeLut(c, signalNames(module)));
      const f = fns.get(c);
      if (f) {
        for (const g of [f, ...(f.more || [])]) {
          if (val.has(g.output.bit)) continue;
          const ins = g.vars.map((x) => get(x.bit));
          if (ins.some((v) => v === undefined)) continue;
          if (ins.some((v) => v !== '0' && v !== '1')) { set(g.output.bit, 'x'); continue; }
          const v = g.table[ins.reduce((acc, x, j) => acc | ((x === '1' ? 1 : 0) << j), 0)];
          set(g.output.bit, v === 1 ? '1' : v === 0 ? '0' : 'x');
        }
        continue;
      }
      if (CARRY_CELLS[c.type]) {
        const out = evalCarryCell(c, get);
        if (out) for (const [p, vs] of Object.entries(out)) (c.connections[p] || []).forEach((b, i) => set(b, vs[i]));
        continue;
      }
      if (!c.type.startsWith('$') || !c.connections.Y || c.connections.Y.every((b) => val.has(b))) continue;
      const out = evalWordCell(c, get);
      if (out) c.connections.Y.forEach((b, i) => set(b, out[i]));
    }
    if (!changed) break;
  }
  return val;
}

const WIRE = {
  1: { stroke: '#009E73', width: 2.6 }, 0: { stroke: '#0072B2', width: 1.6 },
  x: { stroke: '#D55E00', width: 2, dash: '4 2' }, z: { stroke: '#CC79A7', width: 2, dash: '2 2' },
};
function clearAnnotations(svg) {
  for (const el of svg.querySelectorAll('[data-wv]')) {
    el.style.stroke = '';
    el.style.strokeWidth = '';
    el.style.strokeDasharray = '';
    if (el.tagName === 'circle') el.style.fill = '';
    el.removeAttribute('data-wv');
  }
  svg.querySelector('g.wv-labels')?.remove();
}
function annotateSchematic() {
  const svg = view.svg;
  if (!svg) return;
  clearAnnotations(svg);
  state.annotated = null;
  if (!state.fst || !state.drawn || !waveView?.loaded || !$('wv-values').checked) { $('wv-info').textContent = ''; return; }
  const d = state.drawn;
  const module = d.netlist.modules[d.top];
  const scope = simScopeOf(d.top);
  const t = waveView.cursor;
  if (!scope) {
    $('wv-info').textContent = `no instance of ${d.top} in the simulation`;
    return;
  }
  const vals = schematicBits(module, namedBits(module, scope, t));
  const ns = 'http://www.w3.org/2000/svg';
  const labels = document.createElementNS(ns, 'g');
  labels.setAttribute('class', 'wv-labels');
  const byClass = new Map();
  for (const el of svg.querySelectorAll('line[class^="net_"], circle[class^="net_"]')) {
    const cls = el.getAttribute('class');
    if (!byClass.has(cls)) byClass.set(cls, []);
    byClass.get(cls).push(el);
  }
  let shown = 0;
  for (const [cls, els] of byClass) {
    const bits = cls.slice(4).split(',').map(Number);
    const vs = bits.map((b) => vals.get(b));
    if (vs.some((v) => v === undefined)) continue;
    shown++;
    const bus = bits.length > 1;
    const bad = vs.some((v) => v === 'x');
    const style = bus ? (bad ? WIRE.x : { stroke: '#222', width: 2.4 }) : WIRE[vs[0]] || WIRE.x;
    for (const el of els) {
      el.setAttribute('data-wv', '');
      el.style.stroke = style.stroke;
      el.style.strokeWidth = style.width;
      if (style.dash) el.style.strokeDasharray = style.dash;
      if (el.tagName === 'circle') el.style.fill = style.stroke;
    }
    if (bus) {
      // Label on the longest horizontal segment of the bus.
      let best = null;
      for (const el of els) {
        if (el.tagName !== 'line' || el.getAttribute('y1') !== el.getAttribute('y2')) continue;
        const len = Math.abs(el.getAttribute('x2') - el.getAttribute('x1'));
        if (!best || len > best.len) best = { el, len };
      }
      if (best) {
        const x = Math.min(+best.el.getAttribute('x1'), +best.el.getAttribute('x2'));
        const txt = document.createElementNS(ns, 'text');
        txt.setAttribute('class', 'wv-label');
        txt.setAttribute('x', x + 3);
        txt.setAttribute('y', +best.el.getAttribute('y1') - 3);
        const raw = vs.slice().reverse().join('');
        txt.textContent = waveView.format({ kind: 'vec', var: {} }, raw.replace(/z/g, 'Z').replace(/x/g, 'X'));
        if (bad) txt.setAttribute('fill', '#D55E00');
        labels.append(txt);
      }
    }
  }
  svg.append(labels);
  state.annotated = { time: t, nets: shown, of: byClass.size };
  $('wv-info').textContent = `${shown} of ${byClass.size} nets at ${WaveView.timeText(t, state.fst.timescale)}`
    + ` (instance ${scope.name} of ${scope.component})`;
}

// For tests: compute the output ports from all other named values at time t
// and compare them with the simulation.
state.checkValues = (t) => {
  const d = state.drawn;
  const module = d.netlist.modules[d.top];
  const scope = simScopeOf(d.top);
  if (!scope) return null;
  const named = namedBits(module, scope, t);
  // Output bits driven by cells the page evaluates (not by registers).
  const comb = new Set();
  for (const c of Object.values(module.cells || {})) {
    const f = d.fns.get(c) ?? decodeLut(c, signalNames(module));
    if (f) for (const g of [f, ...(f.more || [])]) comb.add(g.output.bit);
    else if (CARRY_CELLS[c.type]) ['O', 'CO', 'S'].forEach((p) => (c.port_directions?.[p] === 'output' ? c.connections[p] : []).forEach((b) => comb.add(b)));
    else if (c.type.startsWith('$') && c.connections.Y && evalWordCell(c, () => '0')) c.connections.Y.forEach((b) => comb.add(b));
  }
  const outBits = Object.values(module.ports).filter((p) => p.direction === 'output').flatMap((p) => p.bits)
    .filter((b) => comb.has(b));
  const given = new Map([...named].filter(([b]) => !outBits.includes(b)));
  const vals = schematicBits(module, given);
  let checked = 0;
  let wrong = 0;
  let unknown = 0;
  for (const b of outBits) {
    if (!named.has(b) || named.get(b) === 'x') continue;
    if (!vals.has(b)) { unknown++; continue; }
    checked++;
    if (vals.get(b) !== named.get(b)) wrong++;
  }
  return { checked, wrong, unknown };
};

// The editors (CodeMirror, bundled by build.sh as the global VhdlEditor):
// the design (schematic and simulation) and the testbench (simulation).
let editor = null;
let tbEditor = null;
function showTab(name) {
  const tb = name === 'testbench';
  $('vhdl').hidden = tb;
  $('tb').hidden = !tb;
  $('tab-design').classList.toggle('on', !tb);
  $('tab-tb').classList.toggle('on', tb);
  (tb ? tbEditor : editor)?.requestMeasure();
}
$('tab-design').onclick = () => showTab('design');
$('tab-tb').onclick = () => showTab('testbench');
state.setTestbench = (text) => VhdlEditor.setText(tbEditor, text);
state.getTestbench = () => VhdlEditor.getText(tbEditor);
state.showTab = showTab;
function getCode() { return VhdlEditor.getText(editor); }
state.getCode = () => getCode();
state.setCode = (text) => VhdlEditor.setText(editor, text);

// Example menu: loads the example (Ctrl+Z in the editor goes back) and
// shows its schematic; the top entity is found automatically.
for (const [i, ex] of EXAMPLES.entries()) $('example').add(new Option(ex.title, String(i)));
$('example').onchange = () => {
  const ex = EXAMPLES[Number($('example').value)];
  if (!ex) return;
  VhdlEditor.setText(editor, ex.text);
  VhdlEditor.setText(tbEditor, ex.tb || '');
  $('top').value = '';
  if (state.ready && !$('run').disabled) state.exampleRun = show();
};
state.examples = EXAMPLES;

async function init() {
  try {
    await loadScript('editor-b64');
    await Promise.all([loadScript('fst-b64'), loadScript('wave-b64')]);
    initWaveView();
    editor = VhdlEditor.create($('vhdl'), EXAMPLES[0].text, () => { if (state.ready) show(); });
    tbEditor = VhdlEditor.create($('tb'), EXAMPLES[0].tb || '', () => { if (state.ready) simulate(); });
  } catch (e) {
    setStatus(`cannot start the editor: ${e}`, true);
    return;
  }
  try {
    const t0 = performance.now();
    setStatus('unpacking…');
    // netlistsvg needs the global ELK of elkjs.
    await Promise.all([startWorker(), loadScript('elk-b64').then(() => loadScript('netlistsvg-b64'))]);
    const dec = new TextDecoder();
    skins.colour = dec.decode(await unpack('skin-colour-b64'));
    skins.minimal = dec.decode(await unpack('skin-minimal-b64'));
    try {
      const saved = localStorage.getItem('vhdl-schematic-skin');
      if (saved && skins[saved]) $('skin').value = saved;
    } catch (e) { /* no storage */ }
    const [wasm, data] = await Promise.all([unpack('yosys-wasm-b64'), unpack('data-tar-b64')]);
    setStatus('compiling…');
    worker.postMessage({ type: 'init', wasm, data }, [wasm, data]);
    await workerReady;
    state.loadMs = performance.now() - t0;
    state.ready = true;
    $('run').disabled = false;
    $('simulate').disabled = false;
    setStatus(`ready (loaded in ${(state.loadMs / 1000).toFixed(1)} s)`);
  } catch (e) {
    setStatus(`cannot start: ${e}. This needs a browser with WebAssembly exception handling (exnref).`, true);
    state.error = String(e);
  }
}

init();
