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
const page_url = /^https?:/.test(process.env.PAGE || '') ? process.env.PAGE
  : pathToFileURL(process.env.PAGE || path.join(root, 'docs/index.html')).href;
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
    if (vhdl !== null) document.getElementById('vhdl').value = vhdl;
    document.getElementById('top').value = top;
    document.getElementById('extra').value = extra;
  }, { vhdl, top, extra });
  const r = await page.evaluate(() => window.schematic.show().then((x) => ({
    status: x.status, cells: x.cells, top: x.top, yosysMs: x.yosysMs, drawMs: x.drawMs,
    svgBytes: x.svg ? x.svg.length : 0, svgText: x.svg || '', error: x.error,
    statusText: document.getElementById('status').textContent,
  })));
  const ok = expectOk ? r.status === 0 && r.svgBytes > 0 : r.status !== 0 && /failed/.test(r.statusText);
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: exit ${r.status}, `
    + (r.svgBytes ? `${r.top}, ${r.cells} cells, svg ${r.svgBytes} bytes, GHDL+Yosys ${r.yosysMs.toFixed(0)} ms, drawing ${r.drawMs.toFixed(0)} ms`
      : `status line: ${r.statusText}`));
  await page.screenshot({ path: path.join(shots, `${kind}-${name}.png`) });
  return r;
}

await run('example', { vhdl: null });
await run('example-again', { vhdl: null });
await run('error', {
  vhdl: `library ieee; use ieee.std_logic_1164.all;
entity broken is port (a : in std_logic; y : out std_logic); end;
architecture rtl of broken is begin y <= a and nothing; end;`,
  expectOk: false,
});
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
const fs = await import('node:fs');
const accu = fs.readFileSync(path.join(here, 'examples/accu.vhd'), 'utf8');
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
await browser.close();
process.exitCode = failed ? 1 : 0;
