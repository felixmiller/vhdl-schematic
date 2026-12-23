// Simulation worker of vhdl-schematic.html: GHDL 6.1.0 for the browser
// (emscripten build, --interp by default). The page puts the emscripten glue,
// which defines GhdlModule, in front of this code. Every command gets a new
// instance (the runtime exits after main) of the module compiled once.
/* global GhdlModule */

let wasmModule = null;
let libraries = []; // [path, bytes] of GHDL's VHDL libraries (ghdl/lib/ghdl/...)

// Files of a ustar archive (regular files only).
function untar(bytes) {
  const files = [];
  const dec = new TextDecoder();
  const str = (o, n) => dec.decode(bytes.subarray(o, o + n)).replace(/\0.*$/s, '');
  for (let o = 0; o + 512 <= bytes.length;) {
    const name = str(o, 100);
    if (!name) break;
    const size = parseInt(str(o + 124, 12).trim() || '0', 8);
    const prefix = str(o + 345, 155);
    const type = str(o + 156, 1);
    if (type === '0' || type === '') files.push([prefix ? `${prefix}/${name}` : name, bytes.slice(o + 512, o + 512 + size)]);
    o += 512 + Math.ceil(size / 512) * 512;
  }
  return files;
}

function mkdirs(FS, dir) {
  let p = '';
  for (const part of dir.split('/').filter(Boolean)) {
    p += `/${part}`;
    try { FS.mkdir(p); } catch (e) { /* exists */ }
  }
}

// One GHDL command in /work with the given files; returns its exit status,
// output and all files of /work afterwards.
async function run(args, files) {
  const out = [];
  const mod = await GhdlModule({
    instantiateWasm(imports, done) {
      WebAssembly.instantiate(wasmModule, imports).then((inst) => done(inst, wasmModule));
      return {};
    },
    print: (s) => out.push(s),
    printErr: (s) => out.push(s),
    preRun: [(m) => { m.ENV.GHDL_PREFIX = '/ghdl/lib/ghdl'; }],
  });
  const { FS } = mod;
  for (const [path, data] of libraries) {
    mkdirs(FS, `/${path.slice(0, path.lastIndexOf('/'))}`);
    FS.writeFile(`/${path}`, data);
  }
  mkdirs(FS, '/work');
  FS.chdir('/work');
  for (const [name, data] of Object.entries(files)) FS.writeFile(name, data);
  let status;
  try {
    status = mod.callMain(args);
  } catch (e) {
    if (typeof e?.status === 'number') status = e.status;
    else return { status: -1, output: out.join('\n'), error: String(e), files: {} };
  }
  const result = {};
  for (const name of FS.readdir('/work')) {
    if (name !== '.' && name !== '..') result[name] = FS.readFile(name);
  }
  return { status, output: out.join('\n'), files: result };
}

onmessage = async (ev) => {
  const msg = ev.data;
  try {
    if (msg.type === 'init') {
      wasmModule = await WebAssembly.compile(msg.wasm);
      libraries = untar(new Uint8Array(msg.data)).filter(([p]) => p.startsWith('ghdl/'));
      postMessage({ id: msg.id, ok: true });
    } else if (msg.type === 'run') {
      const r = await run(msg.args, msg.files);
      postMessage({ id: msg.id, ...r }, Object.values(r.files).map((f) => f.buffer));
    }
  } catch (e) {
    postMessage({ id: msg.id, status: -1, error: String(e), output: '', files: {} });
  }
};
