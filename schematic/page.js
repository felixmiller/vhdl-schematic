// Page logic of vhdl-schematic.html: unpacks the embedded data, starts the
// worker, runs GHDL and Yosys there and draws the JSON netlist with
// netlistsvg. window.schematic exposes the state for automated tests.
const $ = (id) => document.getElementById(id);

const EXAMPLE = `library ieee;
use ieee.std_logic_1164.all;
use ieee.numeric_std.all;

entity counter is
  port (clk, rst, en : in  std_logic;
        q            : out std_logic_vector(3 downto 0);
        max          : out std_logic);
end entity;

architecture rtl of counter is
  signal cnt : unsigned(3 downto 0);
begin
  process (clk)
  begin
    if rising_edge(clk) then
      if rst = '1' then
        cnt <= (others => '0');
      elsif en = '1' then
        cnt <= cnt + 1;
      end if;
    end if;
  end process;

  q   <= std_logic_vector(cnt);
  max <= '1' when cnt = 15 else '0';
end architecture;
`;

const state = { ready: false, runs: 0, last: null };
window.schematic = state;

function setStatus(text, error = false) {
  $('status').textContent = text;
  $('status').classList.toggle('error', error);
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

function yosys(args, files, outputs) {
  const id = nextId++;
  return new Promise((resolve) => {
    pending.set(id, resolve);
    worker.postMessage({ type: 'run', id, args, files, outputs });
  });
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
  $('view').classList.add('dragging');
  $('view').setPointerCapture(ev.pointerId);
  const move = (e) => { view.x = e.clientX - start.x; view.y = e.clientY - start.y; applyTransform(); };
  const up = () => {
    $('view').classList.remove('dragging');
    $('view').removeEventListener('pointermove', move);
    $('view').removeEventListener('pointerup', up);
  };
  $('view').addEventListener('pointermove', move);
  $('view').addEventListener('pointerup', up);
});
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
  // render() logs layout errors and then resolves without a result.
  const svgText = await netlistsvg.render(currentSkin(), netlist);
  if (typeof svgText !== 'string') throw new Error('netlistsvg could not lay out this netlist (see the browser console)');
  const drawMs = performance.now() - t1;
  $('view').innerHTML = svgText;
  view.svg = $('view').querySelector('svg');
  if (keepView) applyTransform(); else fit();
  download('dl-svg', svgText, 'image/svg+xml');
  const top = Object.keys(netlist.modules).find((m) => netlist.modules[m].attributes?.top)
    || Object.keys(netlist.modules)[0];
  const cells = Object.keys(netlist.modules[top].cells).length;
  $('info').textContent = `${top}: ${cells} cells`;
  return { svg: svgText, top, cells, drawMs };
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
  const ghdl = `ghdl --std=${$('std').value}${$('synopsys').checked ? ' -fsynopsys' : ''} design.vhd -e${top ? ` ${top}` : ''}`;
  const script = [ghdl, top ? `hierarchy -top ${top}` : 'hierarchy -auto-top', 'proc', extra,
    'write_json netlist.json'].filter(Boolean).join('; ');
  $('script').textContent = `yosys -p "${script}"`;
  setStatus('synthesizing…');
  const t0 = performance.now();
  const r = await yosys(['-p', script], { 'design.vhd': $('vhdl').value }, ['netlist.json']);
  const tYosys = performance.now() - t0;
  $('log').textContent = r.error || r.stdout + r.stderr;
  const result = { status: r.status, yosysMs: tYosys, error: r.error, svg: null };
  state.last = result;
  state.runs++;
  const json = r.outputs && r.outputs['netlist.json'];
  if (r.status !== 0 || !json) {
    const msg = (r.stderr.split('\n').find((l) => /error|ERROR/.test(l)) || `exit ${r.status}`).trim();
    setStatus(`failed: ${msg}`, true);
    $('logbox').open = true;
    $('run').disabled = false;
    return result;
  }
  try {
    const d = await draw(json, false);
    download('dl-json', json, 'application/json');
    state.netlistJson = json;
    setStatus(`done: GHDL + Yosys ${(tYosys / 1000).toFixed(2)} s, drawing ${(d.drawMs / 1000).toFixed(2)} s`);
    Object.assign(result, d);
  } catch (e) {
    setStatus(`drawing failed: ${e}`, true);
    result.error = String(e);
  }
  $('run').disabled = false;
  return result;
}

$('run').onclick = show;
$('vhdl').addEventListener('keydown', (ev) => {
  if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); show(); }
});
state.show = show;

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

async function init() {
  $('vhdl').value = EXAMPLE;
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
    setStatus(`ready (loaded in ${(state.loadMs / 1000).toFixed(1)} s)`);
  } catch (e) {
    setStatus(`cannot start: ${e}. This needs a browser with WebAssembly exception handling (exnref).`, true);
    state.error = String(e);
  }
}

init();
