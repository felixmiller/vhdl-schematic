// Page side of the demo: sends jobs to worker.js and shows the results.
// window.demo exposes the jobs for automated tests (demo/test.mjs).
const worker = new Worker('worker.js', { type: 'module' });
const pending = new Map();
let nextId = 1;
worker.onmessage = (ev) => {
  const { id } = ev.data;
  pending.get(id)(ev.data);
  pending.delete(id);
};

function yosys(args, files, outputs) {
  const id = nextId++;
  return new Promise((resolve) => {
    pending.set(id, resolve);
    worker.postMessage({ id, args, files, outputs });
  });
}

const $ = (id) => document.getElementById(id);

const jobs = {
  vhdl: () => ({
    script: 'ghdl --std=08 blink.vhd -e blink; synth_ice40 -top blink -json out.json; tee -o stat.txt stat',
    files: { 'blink.vhd': $('blink').value },
  }),
  mixed: () => ({
    script: 'ghdl --std=08 pwm.vhd -e pwm; read_verilog top.v; '
      + 'synth_ice40 -top top -json out.json; tee -o stat.txt stat',
    files: { 'pwm.vhd': $('pwm').value, 'top.v': $('top').value },
  }),
};

async function runJob(name) {
  const job = jobs[name]();
  $('status').textContent = `running ${name}…`;
  $('script').textContent = job.script;
  const t0 = performance.now();
  const r = await yosys(['-q', '-p', job.script], job.files, ['out.json', 'stat.txt']);
  const total = performance.now() - t0;
  if (r.error) {
    $('status').textContent = `error: ${r.error}`;
    return r;
  }
  const json = r.outputs['out.json'];
  $('status').textContent = `${name}: exit ${r.status}, yosys ${r.ms.toFixed(0)} ms (${total.toFixed(0)} ms with setup)`;
  $('log').textContent = (r.outputs['stat.txt'] || '') + r.stdout + r.stderr;
  if (json) {
    const blob = new Blob([json], { type: 'application/json' });
    $('json-info').innerHTML = `${json.length} bytes, <a download="${name}.json" href="${URL.createObjectURL(blob)}">download</a>`;
  } else {
    $('json-info').textContent = 'no netlist written';
  }
  return { ...r, total };
}

async function init() {
  const [blink, pwm, top] = await Promise.all(
    ['designs/blink.vhd', 'designs/pwm.vhd', 'designs/top.v'].map((f) => fetch(f).then((x) => x.text())),
  );
  $('blink').value = blink;
  $('pwm').value = pwm;
  $('top').value = top;
  $('run-vhdl').onclick = () => runJob('vhdl');
  $('run-mixed').onclick = () => runJob('mixed');
  const head = await fetch('yosys.wasm', { method: 'HEAD' });
  const bytes = Number(head.headers.get('content-length'));
  if (bytes) $('size').textContent = `yosys.wasm: ${(bytes / 1048576).toFixed(1)} MiB.`;
  $('status').textContent = 'ready';
  window.demo = { runJob, ready: true, wasmBytes: bytes };
}

init();
