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
    res.writeHead(200, { 'content-length': body.length }).end(body);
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
const examples = await page.evaluate(() => window.schematic.examples.map((e) => ({ name: e.name, title: e.title, text: e.text })));
for (const [i, ex] of examples.entries()) {
  await page.selectOption('#example', String(i));
  const r = await page.evaluate(async () => {
    const x = await window.schematic.exampleRun;
    return { status: x.status, top: x.top, cells: x.cells, code: window.schematic.getCode(), topField: document.getElementById('top').value };
  });
  const want = [...ex.text.matchAll(/^entity\s+(\w+)/gim)].pop()[1];
  const ok = r.status === 0 && r.top === want && r.code === ex.text && r.topField === '';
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
await page.evaluate(() => { document.getElementById('target').value = 'rtl'; });
await browser.close();
if (server) server.close();
process.exitCode = failed ? 1 : 0;
