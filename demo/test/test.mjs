// Milestone 7 check: serve demo/site, open it in headless Chrome, run both
// jobs twice, check the JSON netlists. Prints times and sizes.
//   node demo/test/test.mjs [CHROME]
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const here = path.dirname(fileURLToPath(import.meta.url));
const site = path.resolve(here, '../site');
const chrome = process.argv[2]
  || `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell`;
const types = {
  '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm',
  '.tar': 'application/x-tar', '.vhd': 'text/plain', '.v': 'text/plain', '.json': 'application/json',
};

const server = http.createServer(async (req, res) => {
  const file = path.join(site, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (!file.startsWith(site)) { res.writeHead(403).end(); return; }
  try {
    const target = (await stat(file)).isDirectory() ? path.join(file, 'index.html') : file;
    const body = await readFile(target);
    res.writeHead(200, {
      'content-type': types[path.extname(target)] || 'application/octet-stream',
      'content-length': body.length,
    });
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/`;

const browser = await chromium.launch({ executablePath: chrome });
const page = await browser.newPage();
page.on('console', (m) => { if (m.type() === 'error') console.log(`console: ${m.text()}`); });
page.on('pageerror', (e) => console.log(`page error: ${e}`));
const tLoad = Date.now();
await page.goto(url);
await page.waitForFunction(() => window.demo && window.demo.ready, null, { timeout: 60000 });
console.log(`browser ${browser.version()}, page ready in ${Date.now() - tLoad} ms`);
console.log(`yosys.wasm ${await page.evaluate(() => window.demo.wasmBytes)} bytes`);

let failed = 0;
for (const job of ['vhdl', 'mixed']) {
  for (const round of [1, 2]) {
    const r = await page.evaluate((j) => window.demo.runJob(j), job);
    if (r.error) {
      console.log(`${job} #${round}: error ${r.error}`);
      failed++;
      continue;
    }
    const json = r.outputs['out.json'];
    let top = '-';
    let cells = 0;
    try {
      const net = JSON.parse(json);
      top = Object.keys(net.modules).find((m) => net.modules[m].attributes?.top) || '?';
      cells = Object.keys(net.modules[top]?.cells || {}).length;
    } catch {
      failed++;
    }
    const ok = r.status === 0 && json && cells > 0;
    if (!ok) failed++;
    console.log(`${job} #${round}: exit ${r.status}, yosys ${r.ms.toFixed(0)} ms, `
      + `with setup ${r.total.toFixed(0)} ms, top ${top}, ${cells} cells, json ${json ? json.length : 0} bytes`
      + (ok ? '' : `\n${r.stdout}${r.stderr}`));
  }
}
await browser.close();
server.close();
process.exitCode = failed ? 1 : 0;
