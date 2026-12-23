// Worker of vhdl-schematic.html: runs yosys.wasm (with the built-in ghdl
// command) on an in-memory WASI file system (browser_wasi_shim).
//
// {type: 'init', wasm: ArrayBuffer, data: ArrayBuffer (tar)}
//   -> {type: 'ready', ms} or {type: 'error', error}
// {type: 'load-targets', id, wasm: ArrayBuffer, data: ArrayBuffer (tar)}
//   -> {type: 'loaded', id, ms}: the second module (ABC, FPGA targets) and
//   its data files (Yosys's target directories under share)
// {type: 'run', id, binary: 'main' | 'targets', args: [...],
//  files: {name: text}, outputs: [name, ...]}
//   -> {type: 'done', id, status, ms, stdout, stderr, outputs: {name: text}}
//
// Every run gets a fresh instance and file system (Yosys keeps global
// state); the module is compiled once. The data tar holds the VHDL
// libraries under ghdl/lib/ghdl (the default prefix of this libghdl) and
// Yosys's data files under share (where Yosys looks on WASI).
import {
  WASI, File, Directory, OpenFile, ConsoleStdout, PreopenDirectory,
} from '../ext/browser_wasi_shim-0.4.2/package/dist/index.js';

let wasmModule = null;
let dataFiles = [];
let targetsModule = null;
let targetFiles = [];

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
    if (type === 0x30 || type === 0) files.push([name, u8.subarray(off, off + size)]);
    off += Math.ceil(size / 512) * 512;
  }
  return files;
}

// Directory tree built bottom-up: Directory links its children when it is
// constructed.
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
    v instanceof Map ? new Directory(convert(v)) : new File(v.slice())]));
  return convert(tree);
}

async function run({ binary, args, files, outputs }) {
  const enc = new TextEncoder();
  const targets = binary === 'targets';
  if (targets && !targetsModule) throw new Error('FPGA targets not loaded');
  const entries = dataFiles.concat(targets ? targetFiles : [],
    Object.entries(files).map(([name, text]) => [name, enc.encode(text)]),
  );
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
  const wasi = new WASI(['yosys', ...args], ['NO_COLOR=1'], fds);
  const instance = await WebAssembly.instantiate(targets ? targetsModule : wasmModule, {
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
  const m = ev.data;
  try {
    if (m.type === 'init') {
      const t0 = performance.now();
      wasmModule = await WebAssembly.compile(m.wasm);
      dataFiles = untar(m.data);
      self.postMessage({ type: 'ready', ms: performance.now() - t0 });
    } else if (m.type === 'load-targets') {
      const t0 = performance.now();
      targetsModule = await WebAssembly.compile(m.wasm);
      targetFiles = untar(m.data);
      self.postMessage({ type: 'loaded', id: m.id, ms: performance.now() - t0 });
    } else if (m.type === 'run') {
      self.postMessage({ type: 'done', id: m.id, ...(await run(m)) });
    }
  } catch (e) {
    self.postMessage({ type: 'error', id: m.id, error: String(e) });
  }
};
