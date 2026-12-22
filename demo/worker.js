// Runs yosys.wasm (with the built-in ghdl command) in a worker, on an
// in-memory WASI file system (browser_wasi_shim).
//
// Message in:  {id, args: [...], files: {name: text}, outputs: [name, ...]}
// Message out: {id, status, ms, stdout, stderr, outputs: {name: text}}
//              or {id, error} if yosys.wasm or the libraries did not load.
//
// Each job gets a fresh instance and file system: Yosys keeps global state.
// The VHDL libraries (GHDL's lib/ghdl, from ghdl-libs.tar) are at
// /ghdl/lib/ghdl, the default prefix compiled into this libghdl; Yosys's
// data files (yosys-share.tar) at /share, where Yosys looks on WASI.
import {
  WASI, File, Directory, OpenFile, ConsoleStdout, PreopenDirectory,
} from './vendor/browser_wasi_shim/index.js';

const wasmModule = WebAssembly.compileStreaming(fetch('yosys.wasm'));
const fetchTar = (url) => fetch(url)
  .then((r) => { if (!r.ok) throw new Error(`${url}: ${r.status}`); return r.arrayBuffer(); })
  .then(untar);
const ghdlLibs = fetchTar('ghdl-libs.tar');
const yosysShare = fetchTar('yosys-share.tar');

// Regular files of a ustar archive: [[path, Uint8Array], ...]
function untar(buf) {
  const u8 = new Uint8Array(buf);
  const dec = new TextDecoder();
  const files = [];
  for (let off = 0; off + 512 <= u8.length;) {
    const hdr = u8.subarray(off, off + 512);
    if (hdr.every((b) => b === 0)) break;
    const field = (a, b) => dec.decode(hdr.subarray(a, b)).replace(/\0[\s\S]*$/, '');
    const prefix = field(345, 500);
    const name = (prefix ? `${prefix}/` : '') + field(0, 100);
    const size = parseInt(field(124, 136).trim() || '0', 8);
    const type = hdr[156];
    off += 512;
    if (type === 0x30 || type === 0) files.push([name, u8.slice(off, off + size)]);
    off += Math.ceil(size / 512) * 512;
  }
  return files;
}

// Build the directory tree bottom-up (Directory links its children when
// it is constructed).
function makeRoot(entries) {
  const tree = new Map();
  for (const [path, data] of entries) {
    const parts = path.split('/').filter((p) => p && p !== '.');
    let dir = tree;
    for (const p of parts.slice(0, -1)) {
      if (!dir.has(p)) dir.set(p, new Map());
      dir = dir.get(p);
    }
    dir.set(parts[parts.length - 1], data);
  }
  const convert = (m) => new Map([...m].map(([k, v]) => [k,
    v instanceof Map ? new Directory(convert(v)) : new File(v)]));
  return convert(tree);
}

async function run({ args, files, outputs }) {
  const [module, libs, share] = await Promise.all([wasmModule, ghdlLibs, yosysShare]);
  const enc = new TextEncoder();
  const entries = libs.map(([p, d]) => [`ghdl/lib/ghdl/${p}`, d])
    .concat(share.map(([p, d]) => [`share/${p}`, d]));
  for (const [name, text] of Object.entries(files)) entries.push([name, enc.encode(text)]);
  const root = makeRoot(entries);
  root.set('tmp', new Directory(new Map()));

  let stdout = '';
  let stderr = '';
  const fds = [
    new OpenFile(new File([])),
    ConsoleStdout.lineBuffered((l) => { stdout += `${l}\n`; }),
    ConsoleStdout.lineBuffered((l) => { stderr += `${l}\n`; }),
    new PreopenDirectory('/', root),
  ];
  const wasi = new WASI(['yosys', ...args], ['GHDL_PREFIX=/ghdl/lib/ghdl', 'NO_COLOR=1'], fds);
  const instance = await WebAssembly.instantiate(module, {
    wasi_snapshot_preview1: wasi.wasiImport,
  });
  const t0 = performance.now();
  let status;
  try {
    status = wasi.start(instance);
  } catch (e) {
    status = `trap: ${e}`;
  }
  const ms = performance.now() - t0;
  const dec = new TextDecoder();
  const out = {};
  for (const name of outputs || []) {
    const f = root.get(name);
    if (f instanceof File) out[name] = dec.decode(f.data);
  }
  return { status, ms, stdout, stderr, outputs: out };
}

self.onmessage = async (ev) => {
  const { id } = ev.data;
  try {
    self.postMessage({ id, ...(await run(ev.data)) });
  } catch (e) {
    self.postMessage({ id, error: String(e) });
  }
};
