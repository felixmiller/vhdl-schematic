// Check docs/index.html (or PAGE) in headless Chrome or Firefox, opened from
// disk (file://). Prints timings, writes screenshots to build/schematic/.
//   node schematic/test.mjs [BROWSER_BINARY]     (BROWSER=firefox for Firefox)
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const kind = process.env.BROWSER || 'chromium';
// The cached Firefox build (1509) needs the matching playwright-core (1.58.2).
const pw = await import(pathToFileURL(kind === 'firefox'
  ? path.join(here, 'tools/node_modules/pw-firefox/index.mjs')
  : path.join(root, 'demo/test/node_modules/playwright-core/index.mjs')).href);
const binary = process.argv[2] || (kind === 'firefox'
  ? `${process.env.HOME}/.cache/ms-playwright/firefox-1509/firefox/firefox`
  : `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell`);
// PAGE: a URL, or a page file (default docs/index.html). SERVE=1 serves the
// page's directory over HTTP (the FPGA targets do not load from file://).
const fs = await import('node:fs');
const http = await import('node:http');
let page_url;
let server = null;
const pageFile = /^https?:/.test(process.env.PAGE || '') ? null
  : path.resolve(process.env.PAGE || path.join(root, 'docs/index.html'));
if (!pageFile) {
  page_url = process.env.PAGE;
} else if (process.env.SERVE) {
  const dir = path.dirname(pageFile);
  server = http.createServer((req, res) => {
    const f = path.join(dir, decodeURIComponent(new URL(req.url, 'http://x').pathname));
    const file = f.endsWith('/') ? path.join(f, 'index.html') : f;
    if (!file.startsWith(dir) || !fs.existsSync(file)) { res.writeHead(404).end(); return; }
    const body = fs.readFileSync(file);
    // MIME types as a web server sends them (module scripts need one).
    const types = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.json': 'application/json' };
    const type = types[path.extname(file)] || 'application/octet-stream';
    res.writeHead(200, { 'content-length': body.length, 'content-type': type }).end(body);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  page_url = `http://127.0.0.1:${server.address().port}/${path.basename(pageFile)}`;
} else {
  page_url = pathToFileURL(pageFile).href;
}
const shots = path.join(root, 'build/schematic');

const browser = await pw[kind].launch({ executablePath: binary });
const page = await browser.newPage({ viewport: { width: 1400, height: 800 } });
page.on('pageerror', (e) => console.log(`page error: ${e}`));
page.on('console', (m) => { if (m.type() === 'error') console.log(`console: ${m.text()}`); });

const t0 = Date.now();
await page.goto(page_url);
await page.waitForFunction(() => window.schematic.ready || window.schematic.error, null, { timeout: 180000 });
const st = await page.evaluate(() => ({ ready: window.schematic.ready, error: window.schematic.error, loadMs: window.schematic.loadMs }));
console.log(`${kind} ${browser.version()}, ${page_url.startsWith('file:') ? 'file://' : 'http'}: `
  + `${st.ready ? `ready, ${(st.loadMs / 1000).toFixed(1)} s after start` : `ERROR ${st.error}`} (${Date.now() - t0} ms incl. page load)`);
if (!st.ready) process.exit(1);

let failed = 0;
async function run(name, { vhdl, top = '', extra = '', expectOk = true }) {
  await page.evaluate(({ vhdl, top, extra }) => {
    if (vhdl !== null) window.schematic.setCode(vhdl);
    document.getElementById('top').value = top;
    document.getElementById('extra').value = extra;
  }, { vhdl, top, extra });
  const r = await page.evaluate(() => window.schematic.show().then((x) => ({
    status: x.status, cells: x.cells, top: x.top, yosysMs: x.yosysMs, drawMs: x.drawMs,
    svgBytes: x.svg ? x.svg.length : 0, svgText: x.svg || '', error: x.error,
    statusText: document.getElementById('status').textContent,
  })));
  const ok = expectOk ? r.status === 0 && r.svgBytes > 0 : r.status !== 0 && /failed|cannot load/.test(r.statusText);
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: exit ${r.status}, `
    + (r.svgBytes ? `${r.top}, ${r.cells} cells, svg ${r.svgBytes} bytes, GHDL+Yosys ${r.yosysMs.toFixed(0)} ms, drawing ${r.drawMs.toFixed(0)} ms`
      : `status line: ${r.statusText}`));
  await page.screenshot({ path: path.join(shots, `${kind}-${name}.png`) });
  return r;
}

await run('example', { vhdl: null });
await run('example-again', { vhdl: null });
// Example menu: each example, chosen as a user would, loads and draws
// with its last entity as top (top entity field left empty).
const allExamples = await page.evaluate(() => window.schematic.examples.map((e, i) => ({ index: i, lang: e.lang, name: e.name, title: e.title, text: e.text, tb: e.tb })));
const examples = allExamples.filter((e) => e.lang === 'vhdl');
const vexamples = allExamples.filter((e) => e.lang === 'verilog');
for (const [i, ex] of examples.entries()) {
  await page.selectOption('#example', String(i));
  const r = await page.evaluate(async () => {
    const x = await window.schematic.exampleRun;
    return { status: x.status, top: x.top, cells: x.cells, code: window.schematic.getCode(), tb: window.schematic.getTestbench(), topField: document.getElementById('top').value };
  });
  const want = [...ex.text.matchAll(/^entity\s+(\w+)/gim)].pop()[1];
  const ok = r.status === 0 && r.top === want && r.code === ex.text && r.tb === ex.tb && ex.tb.length > 0 && r.topField === '';
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} example ${ex.name} "${ex.title}": exit ${r.status}, top ${r.top} (want ${want}), ${r.cells} cells`);
  await page.screenshot({ path: path.join(shots, `${kind}-ex-${ex.name}.png`) });
}
const okCount = examples.length >= 8;
if (!okCount) failed++;
console.log(`${okCount ? 'ok  ' : 'FAIL'} ${examples.length} examples in the menu`);
await page.selectOption('#example', '0');
await page.evaluate(() => window.schematic.exampleRun);
await run('error', {
  vhdl: `library ieee; use ieee.std_logic_1164.all;
entity broken is port (a : in std_logic; y : out std_logic); end;
architecture rtl of broken is begin y <= a and nothing; end;`,
  expectOk: false,
});
// Editor: line numbers, VHDL highlighting, GHDL's error marked and
// reachable from the status line (the error run above left it in place).
const ed = await page.evaluate(() => {
  const kw = [...document.querySelectorAll('.cm-content span')].find((e) => e.textContent === 'entity');
  const plain = document.querySelector('.cm-content .cm-line');
  const mark = document.querySelector('.cm-lintRange-error');
  document.getElementById('status').click();
  const sel = window.getSelection().toString();
  return {
    lineNumbers: document.querySelectorAll('.cm-lineNumbers .cm-gutterElement').length,
    keywordColoured: !!kw && getComputedStyle(kw).color !== getComputedStyle(plain).color,
    gutterMark: !!document.querySelector('.cm-lint-marker-error'),
    underlined: mark ? mark.textContent : null,
    selected: sel,
  };
});
const okEd = ed.lineNumbers >= 3 && ed.keywordColoured && ed.gutterMark && ed.underlined === 'nothing';
if (!okEd) failed++;
console.log(`${okEd ? 'ok  ' : 'FAIL'} editor: ${ed.lineNumbers} line numbers, keyword coloured ${ed.keywordColoured}, `
  + `gutter mark ${ed.gutterMark}, underlined "${ed.underlined}", selected after status click "${ed.selected}"`);
await page.screenshot({ path: path.join(shots, `${kind}-editor-error.png`) });

await run('hierarchy', {
  vhdl: `library ieee; use ieee.std_logic_1164.all;
entity half_adder is port (a, b : in std_logic; s, c : out std_logic); end;
architecture rtl of half_adder is begin s <= a xor b; c <= a and b; end;
library ieee; use ieee.std_logic_1164.all;
entity full_adder is port (a, b, cin : in std_logic; s, cout : out std_logic); end;
architecture rtl of full_adder is
  signal s1, c1, c2 : std_logic;
begin
  ha1 : entity work.half_adder port map (a, b, s1, c1);
  ha2 : entity work.half_adder port map (s1, cin, s, c2);
  cout <= c1 or c2;
end;`,
  top: 'full_adder',
});
await run('synth', { vhdl: null, extra: 'synth -flatten' });

// Colour schemes: the full scheme fills flip-flops with Okabe-Ito yellow,
// the minimal one with a pale yellow and leaves gates white.
const accu = fs.readFileSync(path.join(here, 'examples/08-accu.vhd'), 'utf8');
await page.evaluate(() => { document.getElementById('skin').value = 'colour'; });
const full = await run('colours-full', { vhdl: accu, top: 'accu' });
const switched = await page.evaluate(async () => {
  const s = document.getElementById('skin');
  s.value = 'minimal';
  await s.onchange();
  return window.schematic.redraw.svg;
});
await page.screenshot({ path: path.join(shots, `${kind}-colours-minimal.png`) });
const okFull = full.svgText.includes('#f9f3b3') && full.svgText.includes('#f7d999');
const okMin = switched.includes('#fff2cc') && !switched.includes('#f7d999');
if (!okFull || !okMin) failed++;
console.log(`${okFull && okMin ? 'ok  ' : 'FAIL'} colour switch: full scheme ${okFull ? 'present' : 'MISSING'}, minimal after switch ${okMin ? 'present' : 'MISSING'}`);
await page.evaluate(() => { document.getElementById('skin').value = 'colour'; });

// Selection: a real click on the adder of the accumulator (RTL view).
await page.evaluate(() => { document.getElementById('target').value = 'rtl'; });
await run('select-rtl', { vhdl: accu, top: 'accu' });
async function clickCell(pred) {
  const box = await page.evaluate((src) => {
    const p = new Function('c', `return ${src}`);
    const d = window.schematic;
    for (const g of document.querySelectorAll('#view g[id^="cell_"]')) {
      const info = d.select(g.id.slice(5));
      if (info && info.cell && p(info.cell)) {
        d.select(null);
        const r = g.getBoundingClientRect();
        return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
      }
    }
    d.select(null);
    return null;
  }, pred);
  if (box) await page.mouse.click(box.x, box.y);
  return box;
}
await clickCell("c.type === '$add'");
const selRtl = await page.evaluate(() => ({
  open: !document.getElementById('details').hidden,
  title: document.getElementById('d-title').textContent,
  marked: document.querySelectorAll('#view g.selected').length,
}));
const okSel = selRtl.open && selRtl.title === '$add' && selRtl.marked === 1;
if (!okSel) failed++;
console.log(`${okSel ? 'ok  ' : 'FAIL'} select by click: panel ${selRtl.open ? 'open' : 'closed'}, title "${selRtl.title}", ${selRtl.marked} marked`);
await page.screenshot({ path: path.join(shots, `${kind}-select-rtl.png`) });
await page.keyboard.press('Escape');

// Interactive mode with real clicks: the counter starts unknown, a reset
// and three enabled clock cycles (button, then key C) give q = 0011; the
// ALU's bus input a is set in its editor.
async function clickPort(name) {
  const box = await page.evaluate((n) => {
    const g = [...document.querySelectorAll('#view g[id^="cell_"]')].find((x) => x.id === `cell_${n}`);
    const r = g?.querySelector('path')?.getBoundingClientRect();
    return r ? { x: r.x + r.width / 3, y: r.y + r.height / 2 } : null;
  }, name);
  if (box) await page.mouse.click(box.x, box.y);
  return box;
}
const portText = () => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('#view g[id^="cell_"]')]
  .filter((g) => g.querySelector('text.wv-port')).map((g) => [g.id.slice(5), g.querySelector('text.wv-port').textContent])));
{
  const counter = examples.find((e) => e.name === '01-counter');
  await page.evaluate(() => { document.getElementById('target').value = 'generic'; });
  await run('interactive-counter', { vhdl: counter.text });
  await page.click('#isim');
  const start = await portText();
  await clickPort('rst');
  await page.click('#i-clocks button');
  await clickPort('rst');
  await clickPort('en');
  await page.click('#i-clocks button');
  await page.keyboard.press('c');
  await page.keyboard.press('c');
  const after = await portText();
  const info = await page.evaluate(() => document.getElementById('i-info').textContent);
  await page.screenshot({ path: path.join(shots, `${kind}-interactive-counter.png`) });
  const okC = start.q === 'XXXX' && start.clk === '0' && after.q === '0011' && after.max === '0' && after.en === '1'
    && /^4 clock cycles · 0 of 4 register bits unknown/.test(info);
  if (!okC) failed++;
  console.log(`${okC ? 'ok  ' : 'FAIL'} interactive counter: q ${start.q} at the start, after reset and 3 cycles ${after.q}; ${info}`);
  const alu = examples.find((e) => e.name === '05-alu');
  await run('interactive-alu', { vhdl: alu.text });
  await clickPort('a');
  const pop = await page.evaluate(() => !document.getElementById('ipop').hidden);
  await page.fill('#ip-val', '5');
  await page.press('#ip-val', 'Enter');
  await clickPort('b');
  await page.fill('#ip-val', '0b0011');
  await page.press('#ip-val', 'Enter');
  await page.click('#ip-inc');
  const add = await portText();
  await page.keyboard.press('Escape');
  const okA = pop && add.a === '0101' && add.b === '0100' && add.op === '00' && add.y === '1001' && add.zero === '0';
  if (!okA) failed++;
  console.log(`${okA ? 'ok  ' : 'FAIL'} interactive ALU: editor ${pop ? 'opens' : 'missing'}, a ${add.a} + b ${add.b} (op ${add.op}) = ${add.y}, zero ${add.zero}`);
  await page.screenshot({ path: path.join(shots, `${kind}-interactive-alu.png`) });
  await page.click('#i-off');
  const off = await page.evaluate(() => ({ bar: document.getElementById('ibar').hidden, labels: document.querySelectorAll('#view text.wv-port').length }));
  const okO = off.bar && off.labels === 0;
  if (!okO) failed++;
  console.log(`${okO ? 'ok  ' : 'FAIL'} interactive off: bar ${off.bar ? 'hidden' : 'shown'}, ${off.labels} port values left`);
  await page.evaluate(() => { document.getElementById('target').value = 'rtl'; });
}

// Verilog: the language menu switches editors, menu and labels and loads
// the same example in Verilog; every Verilog example draws (Yosys's
// read_verilog) with its top module found automatically; a syntax error is
// marked in the editor.
{
  await page.evaluate(() => { document.getElementById('target').value = 'rtl'; });
  await page.selectOption('#lang', 'verilog');
  const sw = await page.evaluate(async () => {
    const x = await window.schematic.exampleRun;
    return { status: x.status, top: x.top, tab: document.getElementById('tab-design').textContent,
      tbTab: document.getElementById('tab-tb').textContent, options: document.getElementById('example').options.length,
      std: document.getElementById('std').value, synopsys: document.getElementById('synopsys-opt').hidden,
      script: document.getElementById('script').textContent, keywords: document.querySelectorAll('#vhdl .cm-content span').length };
  });
  const okSw = sw.status === 0 && sw.top === 'counter' && sw.tab === 'design.v' && sw.tbTab === 'testbench.v' && sw.options === 8
    && sw.std === '2012' && sw.synopsys && /read_verilog -sv design\.v/.test(sw.script) && sw.keywords > 10;
  if (!okSw) failed++;
  console.log(`${okSw ? 'ok  ' : 'FAIL'} language Verilog: ${sw.tab} / ${sw.tbTab}, ${sw.options} examples, standard ${sw.std}, `
    + `${sw.keywords} highlighted spans, top ${sw.top}, script ${sw.script.split(';')[0]}`);
  for (const ex of vexamples) {
    await page.selectOption('#example', String(ex.index));
    const r = await page.evaluate(async () => {
      const x = await window.schematic.exampleRun;
      return { status: x.status, top: x.top, cells: x.cells, code: window.schematic.getCode(), tb: window.schematic.getTestbench() };
    });
    const mods = [...ex.text.matchAll(/^module\s+(\w+)/gm)].map((m) => m[1]);
    const want = mods[mods.length - 1];
    const ok = r.status === 0 && r.top === want && r.code === ex.text && r.tb === ex.tb && ex.tb.length > 0;
    if (!ok) failed++;
    console.log(`${ok ? 'ok  ' : 'FAIL'} Verilog example ${ex.name} "${ex.title}": exit ${r.status}, top ${r.top} (want ${want}), ${r.cells} cells`);
  }
  await page.screenshot({ path: path.join(shots, `${kind}-verilog-accu.png`) });
  const bad = vexamples[0].text.replace("q <= q + 4'd1;", "q <= q + ;");
  const e = await run('verilog-error', { vhdl: bad, expectOk: false });
  const marks = await page.evaluate(() => document.querySelectorAll('#vhdl .cm-lintRange-error').length);
  const okE = /failed/.test(e.statusText) && marks === 1;
  if (!okE) failed++;
  console.log(`${okE ? 'ok  ' : 'FAIL'} Verilog error marked: ${marks} mark, status "${e.statusText}"`);
  await page.selectOption('#lang', 'vhdl');
  const back = await page.evaluate(async () => {
    const x = await window.schematic.exampleRun;
    return { status: x.status, top: x.top, tab: document.getElementById('tab-design').textContent, std: document.getElementById('std').value };
  });
  // The same example as the last one chosen (the accumulator), in VHDL.
  const okB = back.status === 0 && back.top === 'accu' && back.tab === 'design.vhd' && back.std === '08';
  if (!okB) failed++;
  console.log(`${okB ? 'ok  ' : 'FAIL'} back to VHDL: ${back.tab}, standard ${back.std}, top ${back.top}`);
}

// FPGA targets: loaded on demand; from file:// the page must say why not.
const targets = {
  ice40: 'SB_LUT4', ecp5: 'TRELLIS_FF', gowin: 'DFFRE', gatemate: 'CC_DFF', 'gatemate-luttree': 'CC_L2T4', xilinx: 'FDRE',
};
if (page_url.startsWith('file:')) {
  await page.evaluate(() => { document.getElementById('target').value = 'ice40'; });
  const r = await run('target-from-disk', { vhdl: accu, top: 'accu', expectOk: false });
  const okMsg = /web server/.test(r.statusText);
  if (!okMsg) failed++;
  console.log(`${okMsg ? 'ok  ' : 'FAIL'} targets from disk: ${r.statusText}`);
} else {
  for (const [t, prim] of Object.entries(targets)) {
    await page.evaluate((v) => { document.getElementById('target').value = v; }, t);
    const r = await run(`target-${t}`, { vhdl: accu, top: 'accu' });
    const okPrim = r.svgText.includes(prim);
    if (!okPrim) failed++;
    const luts = await page.evaluate(() => window.schematic.luts());
    const undecoded = luts.filter((l) => !l.decoded).map((l) => l.type);
    const okLuts = luts.length > 0 && undecoded.length === 0;
    if (!okLuts) failed++;
    console.log(`${okLuts ? 'ok  ' : 'FAIL'} ${t}: ${luts.length} LUTs, ${luts.length - undecoded.length} decoded${undecoded.length ? ` (not: ${[...new Set(undecoded)].join(' ')})` : ''}`);
    const extra = t === 'ice40' ? `, targets loaded in ${((await page.evaluate(() => window.schematic.targetsMs)) / 1000).toFixed(1)} s` : '';
    console.log(`${okPrim ? 'ok  ' : 'FAIL'} ${t}: ${prim} ${okPrim ? 'in' : 'NOT in'} the schematic${extra}`);
  }
}
if (!page_url.startsWith('file:')) {
  // LUT function: y = (a and b) or c on iCE40, checked for every input.
  await page.evaluate(() => { document.getElementById('target').value = 'ice40'; });
  await run('lut', {
    vhdl: `library ieee; use ieee.std_logic_1164.all;
entity f is port (a, b, c : in std_logic; y : out std_logic); end;
architecture rtl of f is begin y <= (a and b) or c; end;`, top: 'f',
  });
  await clickCell("/LUT/.test(c.type)");
  const lut = await page.evaluate(() => window.schematic.lutTable());
  let okLut = !!lut && lut.vars.length === 3;
  if (okLut) {
    const names = lut.vars.map((v) => v.signal);
    for (let m = 0; m < 8; m++) {
      const v = Object.fromEntries(names.map((n, j) => [n, (m >> j) & 1]));
      if (lut.table[m] !== ((v.a & v.b) | v.c)) okLut = false;
    }
  }
  const kvCells = await page.evaluate(() => document.querySelectorAll('#details table.kv td').length);
  await page.screenshot({ path: path.join(shots, `${kind}-lut-kv.png`) });
  await page.click('#details .lutview button[data-view="tt"]');
  const ttRows = await page.evaluate(() => document.querySelectorAll('#details table.tt tr').length);
  await page.screenshot({ path: path.join(shots, `${kind}-lut-tt.png`) });
  await page.click('#details .lutview button[data-view="kv"]');
  const ok = okLut && kvCells === 8 && ttRows === 9;
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} LUT (a and b) or c: function ${okLut ? 'correct' : 'WRONG'}, `
    + `KV ${kvCells} cells, truth table ${ttRows - 1} rows, inputs ${lut ? lut.vars.map((v) => `${v.pin}=${v.signal}`).join(' ') : '-'}`);
}
if (!page_url.startsWith('file:')) {
  // GateMate LUT trees: evaluate all decoded LUT cells together (internal
  // nets included) and compare with the VHDL expression for every input.
  await page.evaluate(() => { document.getElementById('target').value = 'gatemate-luttree'; });
  const trees = [
    ['f', 'a, b, c', '(a and b) or c', (v) => (v.a & v.b) | v.c],
    ['g', 'a, b, c, d, e', '((a and b) xor (c or d)) and e', (v) => ((v.a & v.b) ^ (v.c | v.d)) & v.e],
  ];
  for (const [ent, ports, expr, ref] of trees) {
    await run(`luttree-${ent}`, {
      vhdl: `library ieee; use ieee.std_logic_1164.all;
entity ${ent} is port (${ports} : in std_logic; y : out std_logic); end;
architecture rtl of ${ent} is begin y <= ${expr}; end;`, top: ent,
    });
    const cells = await page.evaluate(() => window.schematic.lutDetails());
    const names = ports.split(', ');
    let okFn = cells.some((c) => c.f.stages);
    for (let m = 0; okFn && m < 2 ** names.length; m++) {
      const v = Object.fromEntries(names.map((n, j) => [n, (m >> j) & 1]));
      for (let pass = 0; pass < cells.length; pass++) {
        for (const c of cells) {
          if (c.f.vars.some((x) => !(x.signal in v))) continue;
          const idx = c.f.vars.reduce((acc, x, j) => acc | (v[x.signal] << j), 0);
          v[c.f.output.signal] = c.f.table[idx];
        }
      }
      if (v.y !== ref(v)) okFn = false;
    }
    await clickCell('/^CC_L2T/.test(c.type)');
    const shown = await page.evaluate(() => ({
      stages: document.querySelectorAll('#details .stage').length,
      title: document.getElementById('d-title').textContent,
    }));
    const ok = okFn && shown.stages >= 3;
    if (!ok) failed++;
    console.log(`${ok ? 'ok  ' : 'FAIL'} LUT tree ${expr}: ${cells.map((c) => c.type).join(' ')}, `
      + `function ${okFn ? 'correct' : 'WRONG'}, ${shown.stages} stages shown for ${shown.title}`);
    await page.screenshot({ path: path.join(shots, `${kind}-luttree-${ent}.png`) });
    await page.keyboard.press('Escape');
  }
}
if (!page_url.startsWith('file:')) {
  // Xilinx LUTs with two outputs, instantiated: each output's table.
  await page.evaluate(() => { document.getElementById('target').value = 'xilinx'; });
  await run('lut6_2-cfglut5', {
    vhdl: `library ieee; use ieee.std_logic_1164.all;
entity x is port (a, b, c, d, e, clk, cdi, ce : in std_logic; y5, y6, z5, z6, zc : out std_logic); end;
architecture rtl of x is
  component LUT6_2 is
    generic (INIT : bit_vector(63 downto 0) := x"0000000000000000");
    port (O6, O5 : out std_ulogic; I0, I1, I2, I3, I4, I5 : in std_ulogic);
  end component;
  component CFGLUT5 is
    generic (INIT : bit_vector(31 downto 0) := x"00000000");
    port (CDO, O5, O6 : out std_ulogic; I0, I1, I2, I3, I4, CDI, CE, CLK : in std_ulogic);
  end component;
begin
  l: LUT6_2 generic map (INIT => x"96696996" & x"88888888")
    port map (O6 => y6, O5 => y5, I0 => a, I1 => b, I2 => c, I3 => d, I4 => e, I5 => '1');
  r: CFGLUT5 generic map (INIT => x"FFFE8000")
    port map (CDO => zc, O5 => z5, O6 => z6, I0 => a, I1 => b, I2 => c, I3 => d, I4 => e,
              CDI => cdi, CE => ce, CLK => clk);
end;`, top: 'x',
  });
  const expect = {
    y6: (v) => v.a ^ v.b ^ v.c ^ v.d ^ v.e, // INIT[63:32], I5 = '1'
    y5: (v) => v.a & v.b,
    z6: (v) => (v.e ? v.a | v.b | v.c | v.d : v.a & v.b & v.c & v.d),
    z5: (v) => v.a & v.b & v.c & v.d,
  };
  const cells = await page.evaluate(() => window.schematic.lutDetails());
  const fs = cells.flatMap((c) => [c.f, ...(c.f.more || [])]);
  const checked = [];
  let okFn = fs.length === 4;
  for (const f of fs) {
    const ref = expect[f.output.signal];
    if (!ref) { okFn = false; continue; }
    for (let m = 0; m < 2 ** f.vars.length; m++) {
      const v = { a: 0, b: 0, c: 0, d: 0, e: 0 };
      f.vars.forEach((x, j) => { v[x.signal] = (m >> j) & 1; });
      if (f.table[m] !== ref(v)) okFn = false;
    }
    checked.push(`${f.output.pin}=${f.output.signal} (${f.vars.length} vars)`);
  }
  await clickCell("c.type === 'CFGLUT5'");
  const shown = await page.evaluate(() => ({
    heads: [...document.querySelectorAll('#details h4')].map((h) => h.textContent).filter((t) => /INIT\[/.test(t)).length,
    note: /power-up/.test(document.getElementById('d-body').textContent),
  }));
  await page.screenshot({ path: path.join(shots, `${kind}-cfglut5.png`) });
  await page.keyboard.press('Escape');
  const ok = okFn && shown.heads === 2 && shown.note;
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} LUT6_2 and CFGLUT5: ${checked.join(', ')}, functions ${okFn ? 'correct' : 'WRONG'}, `
    + `CFGLUT5 panel: ${shown.heads} output functions, power-up note ${shown.note ? 'shown' : 'MISSING'}`);
}
if (!page_url.startsWith('file:')) {
  // Gate sets and standard cells: the ALU (combinational) must use only the
  // allowed cells, every cell must decode, and all decoded cells evaluated
  // together (by net bit) must compute the ALU for all 1024 inputs.
  const alu = fs.readFileSync(path.join(here, 'examples/05-alu.vhd'), 'utf8');
  const allowed = {
    'gates-andor': /^\$_(AND|OR|NOT)_$/, 'gates-simple': /^\$_(AND|OR|XOR|MUX|NOT)_$/,
    'gates-nand': /^\$_(NAND|NOT)_$/, 'gates-nor': /^\$_(NOR|NOT)_$/, 'gates-cmos2': /^\$_(NAND|NOR|NOT)_$/,
    'gates-all': /^\$_(AND|NAND|OR|NOR|XOR|XNOR|ANDNOT|ORNOT|NOT)_$/,
    'cells-cmos': /^(NAND|NOR|NOT|BUF)$/, 'cells-sky130': /^sky130_fd_sc_hd__/,
    'cells-gf180': /^gf180mcu_fd_sc_mcu7t5v0__/, 'cells-ihp': /^sg13g2_/,
  };
  const aluRef = (a, b, op) => [(a + b) & 15, (a - b) & 15, a & b, a | b][op];
  for (const [t, rx] of Object.entries(allowed)) {
    await page.evaluate((v) => { document.getElementById('target').value = v; }, t);
    const r = await run(`${t}-alu`, { vhdl: alu, top: 'alu' });
    const res = await page.evaluate(() => {
      const d = window.schematic.drawn;
      const m = d.netlist.modules[d.top];
      const ports = Object.fromEntries(Object.entries(m.ports).map(([n, p]) => [n, p.bits]));
      const cells = Object.values(m.cells).map((c) => c.type);
      const fns = window.schematic.lutDetails().flatMap((c) => [c.f, ...(c.f.more || [])])
        .map((f) => ({ ins: f.vars.map((x) => x.bit), out: f.output.bit, table: f.table }));
      const decoded = window.schematic.lutDetails().length;
      return { ports, cells, fns, decoded };
    });
    const bad = [...new Set(res.cells.filter((c) => !rx.test(c)))];
    let wrong = 0;
    for (let m = 0; m < 1024; m++) {
      const a = m & 15;
      const b = (m >> 4) & 15;
      const op = m >> 8;
      const v = { 0: 0, 1: 1, '0': 0, '1': 1 };
      res.ports.a.forEach((bit, k) => { v[bit] = (a >> k) & 1; });
      res.ports.b.forEach((bit, k) => { v[bit] = (b >> k) & 1; });
      res.ports.op.forEach((bit, k) => { v[bit] = (op >> k) & 1; });
      for (let pass = 0; pass <= res.fns.length; pass++) {
        for (const f of res.fns) {
          if (f.ins.some((x) => v[x] === undefined)) continue;
          v[f.out] = f.table[f.ins.reduce((acc, x, j) => acc | (v[x] << j), 0)];
        }
      }
      const y = res.ports.y.reduce((acc, bit, k) => acc | ((v[bit] ?? 2) << k), 0);
      const want = aluRef(a, b, op);
      if (y !== want || v[res.ports.zero[0]] !== (want === 0 ? 1 : 0)) wrong++;
    }
    const ok = r.status === 0 && !bad.length && res.decoded === res.cells.length && !wrong;
    if (!ok) failed++;
    const types = [...new Set(res.cells)].length;
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${t}: ALU in ${res.cells.length} cells of ${types} types, ${res.decoded} decoded`
      + `${bad.length ? `, not allowed: ${bad.join(' ')}` : ''}, ${wrong ? `${wrong} of 1024 inputs WRONG` : 'correct for all 1024 inputs'}`);
  }
  // Symbols: ANDNOT with its input bubble, the CMOS example's gates and
  // flip-flop on gate symbols, a SKY130 cell's details.
  const sym = async (pred) => page.evaluate((src) => {
    const p = new Function('c', `return ${src}`);
    const d = window.schematic.drawn;
    const m = d.netlist.modules[d.top];
    const name = Object.keys(m.cells).find((n) => p(m.cells[n]));
    const g = name && [...document.querySelectorAll('#view g[id^="cell_"]')].find((x) => x.id === `cell_${name}`);
    return g ? { circles: [...g.querySelectorAll('circle')].map((c) => c.getAttribute('cx')), rects: g.querySelectorAll('rect').length } : null;
  }, pred);
  await page.evaluate(() => { document.getElementById('target').value = 'gates-all'; });
  await run('gates-all-seg7', { vhdl: fs.readFileSync(path.join(here, 'examples/03-seg7.vhd'), 'utf8'), top: 'seg7' });
  const andnot = await sym("c.type === '$_ANDNOT_'");
  const ornot = await sym("c.type === '$_ORNOT_'");
  await page.evaluate(() => { document.getElementById('target').value = 'cells-cmos'; });
  await run('cells-cmos-counter', { vhdl: fs.readFileSync(path.join(here, 'examples/01-counter.vhd'), 'utf8'), top: 'counter' });
  const nand = await sym("c.type === 'NAND'");
  const dff = await sym("c.type === 'DFF'");
  const wires = await page.evaluate(() => document.querySelectorAll('#view line, #view polyline').length);
  const okSym = andnot && andnot.circles.join() === '3' && ornot && ornot.circles.join() === '6'
    && nand && nand.rects === 0 && nand.circles.length === 1 && dff && dff.rects === 1 && wires > 20;
  if (!okSym) failed++;
  console.log(`${okSym ? 'ok  ' : 'FAIL'} symbols: ANDNOT bubble at x ${andnot ? andnot.circles.join() : '-'}, `
    + `ORNOT bubble at x ${ornot ? ornot.circles.join() : '-'}, CMOS counter ${wires} wire segments, `
    + `CMOS NAND ${nand ? `${nand.rects} rects, ${nand.circles.length} bubble` : 'missing'}, DFF ${dff ? `${dff.rects} rect` : 'missing'}`);
  await page.screenshot({ path: path.join(shots, `${kind}-cells-cmos.png`) });
  await page.evaluate(() => { document.getElementById('target').value = 'cells-sky130'; });
  await run('cells-sky130-counter', { vhdl: fs.readFileSync(path.join(here, 'examples/01-counter.vhd'), 'utf8'), top: 'counter' });
  await clickCell("/oi_/.test(c.type)");
  const panel = await page.evaluate(() => ({
    title: document.getElementById('d-title').textContent,
    text: document.getElementById('d-body').textContent,
    kv: document.querySelectorAll('#details table.kv td').length,
  }));
  await page.screenshot({ path: path.join(shots, `${kind}-cells-sky130.png`) });
  await page.keyboard.press('Escape');
  await clickCell("/dfxtp/.test(c.type)");
  const ffText = await page.evaluate(() => document.getElementById('d-body').textContent);
  await page.keyboard.press('Escape');
  const sky = await page.evaluate(() => ({
    wires: document.querySelectorAll('#view line, #view polyline').length,
    ports: document.querySelectorAll('#view g[id^="cell_"] g[id^="port_"], #view [id*="~"]').length,
  }));
  const okPanel = sky.wires > 20 && /area .* µm²/.test(panel.text) && /= /.test(panel.text) && panel.kv > 0 && /flip-flop: stores D/.test(ffText);
  if (!okPanel) failed++;
  console.log(`${okPanel ? 'ok  ' : 'FAIL'} SKY130 counter: ${sky.wires} wire segments; details: ${panel.title}, KV ${panel.kv} cells, flip-flop ${/flip-flop/.test(ffText) ? 'described' : 'MISSING'}`);
}
// Simulation: GHDL in its own worker (sim/, loaded on demand), waveforms in
// Surfer (surfer/). From disk the page must say why it cannot simulate.
async function simulate(name, { vhdl = null, tb = null, stop = '100 us', timeoutMs = 30000 } = {}) {
  const r = await page.evaluate(async ({ vhdl, tb, stop, timeoutMs }) => {
    if (vhdl !== null) window.schematic.setCode(vhdl);
    if (tb !== null) window.schematic.setTestbench(tb);
    document.getElementById('stop').value = stop;
    window.schematic.simTimeoutMs = timeoutMs;
    const x = await window.schematic.simulate();
    return { status: x.status, error: x.error, stage: x.stage, reports: x.reports, errors: x.errors, top: x.top,
      ms: x.ms, wave: x.wave ? x.wave.length : 0, timeout: !!x.timeout,
      statusText: document.getElementById('status').textContent };
  }, { vhdl, tb, stop, timeoutMs });
  await page.screenshot({ path: path.join(shots, `${kind}-sim-${name}.png`) });
  return r;
}
if (page_url.startsWith('file:')) {
  const r = await simulate('from-disk');
  const ok = /web server/.test(r.statusText);
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} simulation from disk: ${r.statusText}`);
  await page.selectOption('#lang', 'verilog');
  await page.evaluate(() => window.schematic.exampleRun);
  const rv = await simulate('from-disk-verilog');
  const okV = /web server/.test(rv.statusText) && /Verilog simulator/.test(rv.statusText);
  if (!okV) failed++;
  console.log(`${okV ? 'ok  ' : 'FAIL'} Verilog simulation from disk: ${rv.statusText}`);
  await page.selectOption('#lang', 'vhdl');
  await page.evaluate(() => window.schematic.exampleRun);
} else {
  await page.evaluate(() => { document.getElementById('target').value = 'rtl'; });
  for (const [i, ex] of examples.entries()) {
    await page.selectOption('#example', String(i));
    await page.evaluate(() => window.schematic.exampleRun);
    const r = await simulate(ex.name);
    const ok = r.status === 0 && r.errors === 0 && r.reports >= 1 && r.wave > 0 && /^simulated to/.test(r.statusText);
    if (!ok) failed++;
    console.log(`${ok ? 'ok  ' : 'FAIL'} simulate ${ex.name}: ${r.top}, ${r.statusText}, FST ${r.wave} bytes`);
    if (i === 6) await page.screenshot({ path: path.join(shots, `${kind}-surfer-fsm.png`) });
    if (i === 0) {
      // Built-in waveform panel: the testbench's signals, the cursor at the
      // end, values on every net of the schematic.
      const wv = await page.evaluate(() => ({
        rows: window.schematic.waveView.rows(), annotated: window.schematic.annotated,
        labels: [...document.querySelectorAll('#view svg text.wv-label')].map((x) => x.textContent),
      }));
      const q = wv.rows.find((r) => r.name === 'q[3:0]');
      const okW = q && q.value === '0100' && wv.annotated && wv.annotated.nets === wv.annotated.of && wv.labels.includes('0100');
      if (!okW) failed++;
      console.log(`${okW ? 'ok  ' : 'FAIL'} waveform panel: ${wv.rows.length} rows, q = ${q ? q.value : '-'}, `
        + `schematic: ${wv.annotated ? `${wv.annotated.nets} of ${wv.annotated.of} nets` : 'no values'}, labels ${wv.labels.join(' ')}`);
      await page.screenshot({ path: path.join(shots, `${kind}-waveview.png`) });
      // Surfer: starts in the iframe (when its tab is opened) and gets the waveform.
      await page.click('#pane-wave');
      const shown = await page.evaluate(() => window.schematic.surferShown.then(() => true, (e) => String(e)));
      await page.waitForTimeout(2500);
      const frame = page.frames().find((f) => /surfer\/index\.html$/.test(f.url()));
      const inFrame = frame ? await frame.evaluate(() => ({
        canvas: !!document.getElementById('the_canvas_id'), msg: document.getElementById('msg')?.textContent || null,
      })) : null;
      const okS = shown === true && inFrame && inFrame.canvas && !inFrame.msg;
      if (!okS) failed++;
      console.log(`${okS ? 'ok  ' : 'FAIL'} Surfer: ${shown === true ? 'started, waveform sent' : shown}${inFrame?.msg ? `, says "${inFrame.msg}"` : ''}`);
      await page.screenshot({ path: path.join(shots, `${kind}-surfer.png`) });
      await page.click('#pane-schematic');
    }
  }
  // Values on the schematic, computed through the cells: the outputs
  // computed from inputs and registers must match the simulation at 12
  // cursor times, for several examples and targets.
  for (const exName of ['01-counter', '05-alu', '07-fsm', '03-seg7']) {
    const ex = examples.find((e) => e.name === exName);
    await page.selectOption('#example', String(examples.indexOf(ex)));
    await page.evaluate(() => window.schematic.exampleRun);
    await simulate(`values-${exName}`);
    for (const t of ['rtl', 'generic', 'gates-nand', 'ice40', 'xilinx', 'cells-sky130', 'cells-ihp']) {
      if (t === 'xilinx' && exName !== '05-alu') continue;
      await page.evaluate((v) => { document.getElementById('target').value = v; }, t);
      await page.evaluate(() => window.schematic.show());
      const res = await page.evaluate(() => {
        const end = window.schematic.lastSimEnd ?? null;
        const v = window.schematic.waveView;
        const out = { checked: 0, wrong: 0, unknown: 0, nets: 0, of: 0 };
        const tEnd = v.cursor;
        for (let k = 1; k <= 12; k++) {
          const t = Math.round(tEnd * k / 12);
          v.setCursor(t);
          const r = window.schematic.checkValues(t);
          if (!r) return null;
          out.checked += r.checked; out.wrong += r.wrong; out.unknown += r.unknown;
          out.nets += window.schematic.annotated.nets; out.of += window.schematic.annotated.of;
        }
        void end;
        return out;
      });
      // The state machine on synthesis targets: synth re-encodes the state
      // register (one-hot), so there is nothing to compute; nothing wrong.
      const reencoded = exName === '07-fsm' && t !== 'rtl';
      const okV = res && (res.checked > 0 || reencoded) && res.wrong === 0;
      if (!okV) failed++;
      console.log(`${okV ? 'ok  ' : 'FAIL'} values ${exName} on ${t}: ${res ? `${res.checked} output bits checked, ${res.wrong} wrong, ${res.unknown} unknown; `
        + `${Math.round(100 * res.nets / res.of)}% of the nets known` : 'no instance found'}`);
      if (exName === '07-fsm' && t === 'rtl') await page.screenshot({ path: path.join(shots, `${kind}-values-fsm.png`) });
    }
    await page.evaluate(() => { document.getElementById('target').value = 'rtl'; });
  }
  // Interactive simulation against GHDL: the testbench's input changes
  // played into the netlist of each target from power-up; all outputs must
  // match the simulation (unknown only before the first reset).
  const ALL_TARGETS = ['rtl', 'generic', 'gates-nand', 'gates-all', 'ice40', 'ecp5', 'gowin', 'gatemate',
    'gatemate-luttree', 'xilinx', 'cells-cmos', 'cells-sky130', 'cells-gf180', 'cells-ihp'];
  for (const exName of ['01-counter', '06-shift-register', '07-fsm', '08-accu', '04-ripple-adder']) {
    const ex = examples.find((e) => e.name === exName);
    await page.selectOption('#example', String(examples.indexOf(ex)));
    await page.evaluate(() => window.schematic.exampleRun);
    await simulate(`replay-${exName}`);
    const rows = [];
    for (const t of exName === '04-ripple-adder' ? ['rtl', 'gates-nand', 'gowin', 'cells-gf180'] : ALL_TARGETS) {
      await page.evaluate((v) => { document.getElementById('target').value = v; }, t);
      await page.evaluate(() => window.schematic.show());
      const r = await page.evaluate(() => window.schematic.interactive.replay());
      const okR = r && r.checked > 0 && r.wrong === 0 && r.unknown <= 1;
      if (!okR) failed++;
      rows.push(`${okR ? '' : 'FAIL '}${t} ${r ? `${r.checked}/${r.wrong}/${r.unknown}` : 'no instance'}`);
      if (r && r.firstWrong.length) rows.push(r.firstWrong.join('; '));
    }
    const okAll = !rows.some((x) => x.startsWith('FAIL'));
    console.log(`${okAll ? 'ok  ' : 'FAIL'} interactive replay ${exName} (checked/wrong/unknown output bits): ${rows.join(', ')}`);
    await page.evaluate(() => { window.schematic.interactive.start(false); document.getElementById('target').value = 'rtl'; });
  }
  const counter = examples[0];
  // A failing assertion: marked in the testbench, counted in the status.
  const failing = counter.tb.replace('assert q = "1111" and max', 'assert q = "1110" and max');
  let r = await simulate('assert-fails', { vhdl: counter.text, tb: failing });
  const marks = await page.evaluate(() => { window.schematic.showTab('testbench'); return document.querySelectorAll('#tb .cm-lintRange-error').length; });
  let ok = r.errors === 1 && /1 error/.test(r.statusText) && marks === 1;
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} failing assertion: ${r.statusText}, ${marks} mark in the testbench`);
  // An analysis error in the testbench.
  r = await simulate('tb-error', { tb: counter.tb.replace('wait for 30 ns;', 'wait for 30 nsx;') });
  ok = r.stage === 'analysis' && /analysis failed/.test(r.statusText);
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} testbench error: ${r.statusText}`);
  // A testbench that never ends, without stop time: the worker is stopped,
  // the next run works again.
  const endless = counter.tb.replace('std.env.finish;', 'wait for 10 ns; loop end loop;');
  r = await simulate('endless', { tb: endless, stop: '', timeoutMs: 4000 });
  const r2 = await simulate('after-endless', { tb: counter.tb });
  ok = r.timeout && /stopped after 4 s/.test(r.statusText) && r2.status === 0 && r2.wave > 0;
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} endless testbench: ${r.statusText}; next run: ${r2.statusText}`);
  await page.evaluate(() => window.schematic.showTab('design'));

  // Verilog simulation (Icarus Verilog): every example runs without errors
  // with its "done" report; the waveform (VCD) reaches the panel and the
  // schematic; the netlists of several targets replay the testbench's
  // inputs with the same outputs as Icarus.
  await page.selectOption('#lang', 'verilog');
  await page.evaluate(() => window.schematic.exampleRun);
  await page.evaluate(() => { document.getElementById('target').value = 'rtl'; });
  const REPLAY = { '01-counter': ALL_TARGETS, '06-shift-register': ['rtl', 'gates-nand', 'ecp5', 'gowin', 'xilinx', 'cells-ihp'],
    '07-fsm': ['rtl', 'generic', 'gatemate', 'cells-sky130'], '08-accu': ['rtl', 'generic', 'ice40', 'cells-gf180'],
    '04-ripple-adder': ['rtl', 'xilinx'], '05-alu': ['rtl', 'gates-all'] };
  for (const ex of vexamples) {
    await page.selectOption('#example', String(ex.index));
    await page.evaluate(() => window.schematic.exampleRun);
    const r = await simulate(`verilog-${ex.name}`);
    const ann = await page.evaluate(() => window.schematic.annotated);
    const ok = r.status === 0 && r.errors === 0 && r.reports >= 1 && r.wave > 0 && /^simulated to/.test(r.statusText)
      && ann && ann.nets === ann.of;
    if (!ok) failed++;
    console.log(`${ok ? 'ok  ' : 'FAIL'} simulate Verilog ${ex.name}: ${r.top}, ${r.statusText}, VCD ${r.wave} bytes, `
      + `schematic ${ann ? `${ann.nets} of ${ann.of} nets` : 'no values'}`);
    if (ex.name === '01-counter') {
      // Surfer with the VCD file.
      await page.click('#pane-wave');
      const shown = await page.evaluate(() => window.schematic.surferShown.then(() => true, (e) => String(e)));
      await page.waitForTimeout(2500);
      const frame = page.frames().find((f) => /surfer\/index\.html$/.test(f.url()));
      const msg = frame ? await frame.evaluate(() => document.getElementById('msg')?.textContent || null) : 'no frame';
      const okS = shown === true && !msg;
      if (!okS) failed++;
      console.log(`${okS ? 'ok  ' : 'FAIL'} Surfer with a VCD file: ${shown === true ? 'shown' : shown}${msg ? `, says "${msg}"` : ''}`);
      await page.screenshot({ path: path.join(shots, `${kind}-surfer-verilog.png`) });
      await page.click('#pane-schematic');
      await page.screenshot({ path: path.join(shots, `${kind}-waveview-verilog.png`) });
    }
    const rows = [];
    for (const t of REPLAY[ex.name] || []) {
      await page.evaluate((v) => { document.getElementById('target').value = v; }, t);
      await page.evaluate(() => window.schematic.show());
      const x = await page.evaluate(() => window.schematic.interactive.replay());
      const okR = x && x.checked > 0 && x.wrong === 0 && x.unknown <= 1;
      if (!okR) failed++;
      rows.push(`${okR ? '' : 'FAIL '}${t} ${x ? `${x.checked}/${x.wrong}/${x.unknown}` : 'no instance'}`);
      if (x && x.firstWrong.length) rows.push(x.firstWrong.join('; '));
    }
    await page.evaluate(() => { window.schematic.interactive.start(false); document.getElementById('target').value = 'rtl'; });
    if (rows.length) {
      const okAll = !rows.some((x) => x.startsWith('FAIL'));
      console.log(`${okAll ? 'ok  ' : 'FAIL'} Verilog replay ${ex.name} (checked/wrong/unknown): ${rows.join(', ')}`);
    }
  }
  // Messages: a failing check marked in the testbench with its time; a
  // compile error marked in the design; a testbench without $finish is
  // stopped (stop time, else the time limit).
  const vc = vexamples[0];
  await page.selectOption('#example', String(vc.index));
  await page.evaluate(() => window.schematic.exampleRun);
  let v = await simulate('verilog-error-check', { tb: vc.tb.replace("q !== 4'd15 || max", "q !== 4'd14 || max") });
  let vm = await page.evaluate(() => { window.schematic.showTab('testbench'); return [...document.querySelectorAll('#tb .cm-lintRange-error')].length; });
  const hover = await page.evaluate(() => window.schematic.lastSim && window.schematic.lastSim.log.includes('counter should be at 15'));
  ok = v.errors === 1 && /1 error/.test(v.statusText) && vm === 1 && hover;
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} Verilog $error: ${v.statusText}, ${vm} mark in the testbench`);
  v = await simulate('verilog-compile-error', { vhdl: vc.text.replace('output wire       max', 'output wire       max,') });
  vm = await page.evaluate(() => { window.schematic.showTab('design'); return document.querySelectorAll('#vhdl .cm-lintRange-error').length; });
  ok = v.stage === 'compilation' && /compilation failed/.test(v.statusText) && vm >= 1;
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} Verilog compile error: ${v.statusText}, ${vm} mark(s) in the design`);
  v = await simulate('verilog-stop', { vhdl: vc.text, tb: vc.tb.replace('    $finish;\n', ''), stop: '1 us' });
  ok = v.status === 0 && /simulated to 1 us/.test(v.statusText);
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} Verilog stop time: ${v.statusText}`);
  v = await simulate('verilog-endless', { tb: vc.tb.replace('    $finish;\n', ''), stop: '', timeoutMs: 4000 });
  const v2 = await simulate('verilog-after-endless', { tb: vc.tb });
  ok = v.timeout && /stopped after 4 s/.test(v.statusText) && v2.status === 0 && v2.wave > 0;
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} Verilog endless testbench: ${v.statusText}; next run: ${v2.statusText}`);
  await page.selectOption('#lang', 'vhdl');
  await page.evaluate(() => window.schematic.exampleRun);
}
await page.evaluate(() => { document.getElementById('target').value = 'rtl'; });
await browser.close();
if (server) server.close();
process.exitCode = failed ? 1 : 0;
