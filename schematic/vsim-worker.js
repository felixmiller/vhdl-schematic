// Verilog simulation worker of vhdl-schematic.html (a module worker):
// Icarus Verilog's three programs (ivlpp preprocessor, ivl compiler, vvp
// runtime), emscripten ES module builds. The page sends their loader texts
// and wasm bytes once ('init'); every command gets a new instance of the
// program, compiled once, in /work with the given files.

const factories = {};
const modules = {};

async function run(program, args, files) {
  const stdout = [];
  const stderr = [];
  const mod = await factories[program]({
    instantiateWasm(imports, done) {
      WebAssembly.instantiate(modules[program], imports).then((inst) => done(inst, modules[program]));
      return {};
    },
    print: (s) => stdout.push(s),
    printErr: (s) => stderr.push(s),
  });
  const { FS } = mod;
  try { FS.mkdir('/work'); } catch (e) { /* exists */ }
  FS.chdir('/work');
  for (const [name, data] of Object.entries(files)) FS.writeFile(name, data);
  let status;
  try {
    status = mod.callMain(args);
  } catch (e) {
    if (typeof e?.status === 'number') status = e.status;
    else return { status: -1, stdout: stdout.join('\n'), stderr: stderr.join('\n'), error: String(e), files: {} };
  }
  const result = {};
  for (const name of FS.readdir('/work')) {
    if (name !== '.' && name !== '..' && !(name in files)) result[name] = FS.readFile(name);
  }
  return { status, stdout: stdout.join('\n'), stderr: stderr.join('\n'), files: result };
}

onmessage = async (ev) => {
  const msg = ev.data;
  try {
    if (msg.type === 'init') {
      for (const [name, { js, wasm }] of Object.entries(msg.programs)) {
        modules[name] = await WebAssembly.compile(wasm);
        const url = URL.createObjectURL(new Blob([js], { type: 'text/javascript' }));
        factories[name] = (await import(url)).default;
      }
      postMessage({ id: msg.id, ok: true });
    } else if (msg.type === 'run') {
      const r = await run(msg.program, msg.args, msg.files);
      postMessage({ id: msg.id, ...r }, Object.values(r.files).map((f) => f.buffer));
    }
  } catch (e) {
    postMessage({ id: msg.id, status: -1, error: String(e), stdout: '', stderr: '', files: {} });
  }
};
