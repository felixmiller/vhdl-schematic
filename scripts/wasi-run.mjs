// Run a wasm32-wasip1 program under node:wasi.
//   node --experimental-wasm-exnref wasi-run.mjs PROG.wasm [ARGS...]
// The current directory is preopened as "." (the program sees it as its
// root and resolves relative paths in it). WASI_DIRS adds host directories,
// colon separated: DIR keeps its host path, GUEST=DIR maps it to GUEST
// (e.g. WASI_DIRS=/work:/share=/work/build/yosys-wasi/share).
// WASI_ROOT=1 preopens the host's "/" as "/" instead of ".", and sets PWD to
// the current directory (for test binaries that chdir to $PWD at start).
import { readFileSync } from 'node:fs';
import { WASI } from 'node:wasi';
import process from 'node:process';

const [file, ...args] = process.argv.slice(2);
const preopens = process.env.WASI_ROOT ? { '/': '/' } : { '.': '.' };
const env = { ...process.env };
if (process.env.WASI_ROOT) env.PWD = process.cwd();
for (const d of (process.env.WASI_DIRS || '').split(':').filter(Boolean)) {
  const [guest, host] = d.includes('=') ? d.split('=', 2) : [d, d];
  preopens[guest] = host;
}

const wasi = new WASI({
  version: 'preview1',
  args: [file, ...args],
  env,
  preopens,
  returnOnExit: true,
});
const { instance } = await WebAssembly.instantiate(
  readFileSync(file), wasi.getImportObject());
process.exitCode = wasi.start(instance);
