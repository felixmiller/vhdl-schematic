// VCD reader for vhdl-schematic.html (what Icarus Verilog's $dumpvars
// writes), with the same result as fst.js:
// Vcd.read(bytes) -> { timescale, unit, start, end, scopes, signals }:
//   timescale: exponent of the time unit (-12 for ps); times are integers
//   in that unit (a "10 ps" timescale multiplies the file's times by
//   unit = 10),
//   scopes: tree of { name, type, component, scopes, vars } (component is
//   empty: VCD has no module names),
//   vars: { name, handle, length, type, direction } with name "q[3:0]" and
//   FST variable type codes as the waveform panel reads them (23 logic,
//   25 for integers: shown as signed decimal, 3 real ...),
//   signals[handle]: { times: [time], values: [string] }, vectors padded
//   to their width as VCD defines (a leading 0/1 extends with 0, x with x,
//   z with z).
const Vcd = (() => {
  const TYPES = {
    integer: 25, int: 25, shortint: 25, longint: 26, byte: 27, real: 3, realtime: 3, shortreal: 29,
    parameter: 2, event: 0, time: 8, string: 21,
  };
  const UNITS = { s: 0, ms: -3, us: -6, ns: -9, ps: -12, fs: -15 };

  function pad(v, len) {
    if (v.length >= len) return v.length > len ? v.slice(v.length - len) : v;
    const c = v[0] === 'x' || v[0] === 'X' ? 'x' : v[0] === 'z' || v[0] === 'Z' ? 'z' : '0';
    return c.repeat(len - v.length) + v;
  }

  function read(bytes) {
    const text = new TextDecoder().decode(bytes);
    const root = { name: '', type: -1, component: '', scopes: [], vars: [] };
    const stack = [root];
    const byId = new Map(); // id code -> handle
    const lengths = [0];
    const signals = [null];
    const out = { timescale: -9, unit: 1, start: 0, end: 0, scopes: root.scopes, signals };
    const re = /\S+/g;
    const next = () => { const m = re.exec(text); return m ? m[0] : null; };
    // Tokens up to $end.
    const upToEnd = () => {
      const t = [];
      for (let w = next(); w !== null && w !== '$end'; w = next()) t.push(w);
      return t;
    };
    let time = 0;
    let started = false;
    const set = (id, value) => {
      const h = byId.get(id);
      if (h === undefined) return;
      const s = signals[h];
      const v = lengths[h] > 1 && !s.real ? pad(value, lengths[h]) : value;
      const n = s.times.length;
      if (n && s.times[n - 1] === time) s.values[n - 1] = v;
      else if (!n || s.values[n - 1] !== v) { s.times.push(time); s.values.push(v); }
    };
    for (let w = next(); w !== null; w = next()) {
      if (w[0] === '$') {
        switch (w) {
          case '$timescale': {
            const t = upToEnd().join('');
            const m = /^(1|10|100)\s*(s|ms|us|ns|ps|fs)$/.exec(t);
            if (m) { out.unit = Number(m[1]); out.timescale = UNITS[m[2]]; }
            break;
          }
          case '$scope': {
            const [type, name] = upToEnd();
            const scope = { name: name || '', type, component: '', scopes: [], vars: [] };
            stack[stack.length - 1].scopes.push(scope);
            stack.push(scope);
            break;
          }
          case '$upscope':
            upToEnd();
            if (stack.length > 1) stack.pop();
            break;
          case '$var': {
            const [type, size, id, ref, ...rest] = upToEnd();
            const length = Number(size) || 1;
            let h = byId.get(id);
            if (h === undefined) {
              h = signals.length;
              byId.set(id, h);
              lengths.push(length);
              signals.push({ times: [], values: [], real: ['real', 'realtime', 'shortreal'].includes(type) });
            }
            stack[stack.length - 1].vars.push({
              name: ref + rest.join(''), handle: h, length, type: TYPES[type] ?? 23, direction: 0,
            });
            break;
          }
          case '$dumpvars': case '$dumpall': case '$dumpon': case '$dumpoff': case '$end':
            break; // value changes follow (up to $end)
          default:
            upToEnd(); // $date, $version, $comment, $enddefinitions
        }
        continue;
      }
      const c = w[0];
      if (c === '#') {
        time = Number(w.slice(1)) * out.unit;
        if (!started) { out.start = time; started = true; }
        if (time > out.end) out.end = time;
      } else if (c === 'b' || c === 'B') {
        set(next(), w.slice(1).toLowerCase());
      } else if (c === 'r' || c === 'R') {
        set(next(), String(Number(w.slice(1))));
      } else if (c === 's' || c === 'S') {
        next(); // strings are not shown
      } else {
        set(w.slice(1), c.toLowerCase());
      }
    }
    return out;
  }

  return { read: async (bytes) => read(bytes) };
})();
if (typeof module !== 'undefined') module.exports = Vcd;
