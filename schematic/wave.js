// Small waveform viewer of vhdl-schematic.html (canvas): the signals of an
// FST file read by fst.js, a time axis, zoom and pan, and a cursor whose
// time the page uses to show values on the schematic.
//   const v = WaveView.create(host, { onCursor(t) {} });
//   v.load(fst); v.setRadix('auto'|'bin'|'hex'|'unsigned'|'signed');
//   v.zoom(f); v.fit(); v.step(-1|1); v.cursor; v.valueAt(handle, t)
const WaveView = (() => {
  const ROW = 22;
  const AXIS = 24;
  const NAME_W = 210;
  const COL = {
    text: '#222', dim: '#777', grid: '#e8e8e8', names: '#f6f6f6', sel: '#dceaf7', wave: '#0072B2',
    bad: '#D55E00', z: '#CC79A7', cursor: '#E69F00', end: '#f0f0f0', axis: '#fafafa',
  };
  const LOGIC = { x: 'X', z: 'Z', h: 'H', u: 'U', w: 'W', l: 'L', '-': '-', '?': '?' };
  const UNITS = ['fs', 'ps', 'ns', 'us', 'ms', 's'];

  // Index of the last change at or before t (-1 if none).
  function indexAt(sig, t) {
    let lo = 0;
    let hi = sig.times.length - 1;
    let res = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (sig.times[mid] <= t) { res = mid; lo = mid + 1; } else hi = mid - 1;
    }
    return res;
  }

  function kindOf(v) {
    if (v.enumTable) return 'enum';
    if ([3, 4, 13, 29].includes(v.type)) return 'real';
    if ([5, 25, 26, 27].includes(v.type)) return 'int';
    return v.length === 1 ? 'bit' : 'vec';
  }

  function format(item, raw, radix) {
    if (raw === undefined) return '';
    const v = item.var;
    switch (item.kind) {
      case 'bit': return LOGIC[raw] || raw;
      case 'enum': return v.enumTable.map.get(raw) ?? raw;
      case 'real': return raw;
      case 'int':
        if (!/^[01]+$/.test(raw)) return 'X';
        return String(BigInt.asIntN(raw.length, BigInt(`0b${raw}`)));
      default: {
        if (!/^[01]+$/.test(raw)) return raw.replace(/[xzhuwl]/g, (c) => LOGIC[c]);
        const r = radix === 'auto' ? (raw.length <= 8 ? 'bin' : 'hex') : radix;
        const n = BigInt(`0b${raw}`);
        if (r === 'bin') return raw;
        if (r === 'hex') return `x${n.toString(16).toUpperCase().padStart(Math.ceil(raw.length / 4), '0')}`;
        if (r === 'signed') return String(BigInt.asIntN(raw.length, n));
        return String(n);
      }
    }
  }

  // Time in the file's unit (10^timescale s) as text with a fitting unit.
  function timeText(t, timescale, step = t) {
    const exp = timescale;
    let u = Math.min(5, Math.max(0, Math.floor((exp + 15) / 3)));
    const unitExp = (k) => -15 + 3 * k;
    // Largest unit in which the step is at least 1.
    while (u < 5 && Math.abs(step) * 10 ** (exp - unitExp(u + 1)) >= 1) u++;
    while (u > 0 && Math.abs(step || 1) * 10 ** (exp - unitExp(u)) < 1) u--;
    const v = t * 10 ** (exp - unitExp(u));
    return `${Number(v.toPrecision(6))} ${UNITS[u]}`;
  }

  function niceStep(raw) {
    const p = 10 ** Math.floor(Math.log10(raw));
    for (const m of [1, 2, 5, 10]) if (m * p >= raw) return m * p;
    return 10 * p;
  }

  function create(host, opts = {}) {
    host.classList.add('waveview');
    host.innerHTML = '<canvas class="wv-axis"></canvas><div class="wv-scroll"><canvas class="wv-rows" tabindex="0"></canvas></div>';
    const axis = host.querySelector('.wv-axis');
    const scroll = host.querySelector('.wv-scroll');
    const rows = host.querySelector('.wv-rows');
    const st = {
      fst: null, items: [], visible: [], t0: 0, scale: 1, cursor: 0, radix: 'auto', selected: null, end: 0,
    };

    function buildItems(scopes, depth, top) {
      const out = [];
      for (const sc of scopes) {
        const group = { type: 'scope', name: sc.name, component: sc.component, depth, open: top, children: [] };
        for (const v of sc.vars) {
          group.children.push({ type: 'var', name: v.name, var: v, kind: kindOf(v), depth: depth + 1, sig: st.fst.signals[v.handle] });
        }
        group.children.push(...buildItems(sc.scopes, depth + 1, false));
        out.push(group);
      }
      return out;
    }
    function flatten(items, out = []) {
      for (const it of items) {
        out.push(it);
        if (it.type === 'scope' && it.open) flatten(it.children, out);
      }
      return out;
    }

    const xOf = (t) => NAME_W + (t - st.t0) * st.scale;
    const tOf = (x) => st.t0 + (x - NAME_W) / st.scale;
    const waveW = () => Math.max(10, host.clientWidth - NAME_W);

    function sizeCanvas(c, w, h) {
      const dpr = window.devicePixelRatio || 1;
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
      c.style.width = `${w}px`;
      c.style.height = `${h}px`;
      const g = c.getContext('2d');
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.font = '12px ui-monospace, monospace';
      g.textBaseline = 'middle';
      return g;
    }

    function drawAxis() {
      const w = host.clientWidth;
      const g = sizeCanvas(axis, w, AXIS);
      g.fillStyle = COL.axis;
      g.fillRect(0, 0, w, AXIS);
      g.fillStyle = COL.dim;
      g.fillText(st.fst ? `cursor ${timeText(st.cursor, st.fst.timescale)}` : '', 6, AXIS / 2);
      if (!st.fst) return;
      const step = niceStep(90 / st.scale);
      g.strokeStyle = '#bbb';
      for (let t = Math.ceil(st.t0 / step) * step; xOf(t) < w; t += step) {
        const x = Math.round(xOf(t)) + 0.5;
        if (x < NAME_W) continue;
        g.beginPath(); g.moveTo(x, AXIS - 6); g.lineTo(x, AXIS); g.stroke();
        g.fillStyle = COL.dim;
        g.fillText(timeText(t, st.fst.timescale, step), x + 3, AXIS / 2 - 2);
      }
      const cx = xOf(st.cursor);
      if (cx >= NAME_W) {
        g.fillStyle = COL.cursor;
        g.fillRect(cx - 1, 0, 2, AXIS);
      }
      g.strokeStyle = '#ccc';
      g.beginPath(); g.moveTo(0, AXIS - 0.5); g.lineTo(w, AXIS - 0.5); g.stroke();
    }

    function drawRows() {
      const w = host.clientWidth;
      const h = Math.max(st.visible.length * ROW, scroll.clientHeight - 1);
      const g = sizeCanvas(rows, w, h);
      g.fillStyle = '#fff';
      g.fillRect(0, 0, w, h);
      if (!st.fst) return;
      const xEnd = xOf(st.end);
      if (xEnd < w) { g.fillStyle = COL.end; g.fillRect(Math.max(NAME_W, xEnd), 0, w, h); }
      st.visible.forEach((it, i) => {
        const y = i * ROW;
        g.fillStyle = it === st.selected ? COL.sel : COL.names;
        g.fillRect(0, y, NAME_W, ROW);
        g.strokeStyle = COL.grid;
        g.beginPath(); g.moveTo(0, y + ROW - 0.5); g.lineTo(w, y + ROW - 0.5); g.stroke();
        const indent = 6 + it.depth * 12;
        if (it.type === 'scope') {
          g.fillStyle = COL.text;
          const comp = it.component && it.component !== it.name ? ` (${it.component})` : '';
          g.fillText(`${it.open ? '▾' : '▸'} ${it.name}${comp}`, indent - 4, y + ROW / 2);
          return;
        }
        const val = format(it, it.sig.values[indexAt(it.sig, st.cursor)], st.radix);
        g.save();
        g.beginPath(); g.rect(0, y, NAME_W - 4, ROW); g.clip();
        g.fillStyle = COL.text;
        g.fillText(it.name, indent, y + ROW / 2);
        g.textAlign = 'right';
        g.fillStyle = /[XUWZ-]/.test(val) && it.kind !== 'enum' ? COL.bad : COL.dim;
        g.fillText(val, NAME_W - 8, y + ROW / 2);
        g.restore();
        g.save();
        g.beginPath(); g.rect(NAME_W, y, w - NAME_W, ROW); g.clip();
        drawSignal(g, it, y, w);
        g.restore();
      });
      g.strokeStyle = '#ccc';
      g.beginPath(); g.moveTo(NAME_W - 0.5, 0); g.lineTo(NAME_W - 0.5, h); g.stroke();
      const cx = xOf(st.cursor);
      if (cx >= NAME_W) { g.fillStyle = COL.cursor; g.fillRect(cx - 1, 0, 2, h); }
    }

    function drawSignal(g, it, y, w) {
      const sig = it.sig;
      const tStart = tOf(NAME_W);
      const tStop = Math.min(tOf(w), st.end);
      let i = Math.max(0, indexAt(sig, tStart));
      const hi = y + 5;
      const lo = y + ROW - 5;
      const mid = y + ROW / 2;
      for (; i < sig.times.length && sig.times[i] <= tStop; i++) {
        const x0 = Math.max(NAME_W - 2, xOf(sig.times[i]));
        const x1 = Math.min(w + 2, xOf(i + 1 < sig.times.length ? Math.min(sig.times[i + 1], st.end) : st.end));
        if (x1 < NAME_W) continue;
        const raw = sig.values[i];
        if (it.kind === 'bit') {
          const v = LOGIC[raw] || raw;
          g.lineWidth = 1.5;
          if (v === '1' || v === 'H') { g.strokeStyle = COL.wave; line(g, x0, hi, x1, hi); } else if (v === '0' || v === 'L') {
            g.strokeStyle = COL.wave; line(g, x0, lo, x1, lo);
          } else if (v === 'Z') { g.strokeStyle = COL.z; line(g, x0, mid, x1, mid); } else {
            g.fillStyle = 'rgba(213,94,0,0.18)'; g.fillRect(x0, hi, x1 - x0, lo - hi);
            g.strokeStyle = COL.bad; line(g, x0, hi, x1, hi); line(g, x0, lo, x1, lo);
          }
          // Edge to the previous value.
          if (i > 0 && sig.times[i] >= tStart) { g.strokeStyle = COL.wave; line(g, x0, hi, x0, lo); }
        } else {
          const text = format(it, raw, st.radix);
          const bad = it.kind !== 'enum' && it.kind !== 'real' && /[XUWZ-]/.test(text);
          const s = Math.min(3, (x1 - x0) / 2);
          g.strokeStyle = bad ? COL.bad : COL.wave;
          g.lineWidth = 1.2;
          g.beginPath();
          g.moveTo(x0, mid); g.lineTo(x0 + s, hi); g.lineTo(x1 - s, hi); g.lineTo(x1, mid);
          g.lineTo(x1 - s, lo); g.lineTo(x0 + s, lo); g.closePath();
          if (bad) { g.fillStyle = 'rgba(213,94,0,0.15)'; g.fill(); }
          g.stroke();
          const room = x1 - x0 - 2 * s - 4;
          if (room > 8) {
            let label = text;
            while (label.length > 1 && g.measureText(label).width > room) label = `${label.slice(0, -2)}…`;
            if (g.measureText(label).width <= room) {
              g.fillStyle = COL.text;
              g.fillText(label, Math.max(x0 + s + 2, NAME_W + 2), mid + 0.5);
            }
          }
        }
      }
    }
    function line(g, x0, y0, x1, y1) { g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); }

    function redraw() {
      st.visible = flatten(st.items);
      drawAxis();
      drawRows();
    }
    function setCursor(t, notify = true) {
      st.cursor = Math.max(0, Math.min(st.end, Math.round(t)));
      redraw();
      if (notify && opts.onCursor) opts.onCursor(st.cursor);
    }
    function fit() {
      st.t0 = 0;
      st.scale = waveW() / Math.max(1, st.end) * 0.98;
      redraw();
    }
    function zoom(f, atX = NAME_W + waveW() / 2) {
      const t = tOf(atX);
      st.scale = Math.min(Math.max(st.scale * f, waveW() / Math.max(1, st.end) / 4), 200);
      st.t0 = Math.max(0, t - (atX - NAME_W) / st.scale);
      redraw();
    }
    // Next or previous change of the selected signal (else of all shown ones).
    function step(dir) {
      const items = st.selected?.type === 'var' ? [st.selected] : st.visible.filter((it) => it.type === 'var');
      let best = null;
      for (const it of items) {
        const k = indexAt(it.sig, st.cursor);
        const t = dir > 0 ? it.sig.times[k + 1] : (it.sig.times[k] < st.cursor ? it.sig.times[k] : it.sig.times[k - 1]);
        if (t === undefined) continue;
        if (best === null || (dir > 0 ? t < best : t > best)) best = t;
      }
      if (best === null) return;
      setCursor(best);
      const x = xOf(best);
      if (x < NAME_W || x > host.clientWidth - 10) { st.t0 = Math.max(0, best - waveW() / st.scale / 2); redraw(); }
    }

    // Mouse: click sets the cursor (or opens a scope, selects a signal),
    // drag pans, Ctrl+wheel zooms, Shift+wheel pans.
    let drag = null;
    rows.addEventListener('pointerdown', (ev) => {
      rows.focus();
      drag = { x: ev.clientX, t0: st.t0, moved: false };
      rows.setPointerCapture(ev.pointerId);
    });
    rows.addEventListener('pointermove', (ev) => {
      if (!drag) return;
      const dx = ev.clientX - drag.x;
      if (Math.abs(dx) > 3) drag.moved = true;
      if (drag.moved && ev.offsetX > NAME_W - dx) { st.t0 = Math.max(0, drag.t0 - dx / st.scale); redraw(); }
    });
    rows.addEventListener('pointerup', (ev) => {
      const d = drag;
      drag = null;
      if (!d || d.moved || !st.fst) return;
      const it = st.visible[Math.floor(ev.offsetY / ROW)];
      if (ev.offsetX < NAME_W) {
        if (!it) return;
        if (it.type === 'scope') it.open = !it.open;
        else st.selected = st.selected === it ? null : it;
        redraw();
      } else {
        setCursor(tOf(ev.offsetX));
      }
    });
    axis.addEventListener('pointerdown', (ev) => { if (st.fst && ev.offsetX >= NAME_W) setCursor(tOf(ev.offsetX)); });
    host.addEventListener('wheel', (ev) => {
      if (!st.fst) return;
      if (ev.ctrlKey || ev.metaKey) {
        ev.preventDefault();
        zoom(ev.deltaY < 0 ? 1.25 : 0.8, Math.max(NAME_W, ev.offsetX));
      } else if (ev.shiftKey || Math.abs(ev.deltaX) > Math.abs(ev.deltaY)) {
        ev.preventDefault();
        st.t0 = Math.max(0, st.t0 + (ev.deltaX || ev.deltaY) / st.scale);
        redraw();
      }
    }, { passive: false });
    rows.addEventListener('keydown', (ev) => {
      const keys = { ArrowLeft: () => step(-1), ArrowRight: () => step(1), '+': () => zoom(1.5), '-': () => zoom(1 / 1.5), f: fit };
      if (keys[ev.key]) { ev.preventDefault(); keys[ev.key](); }
    });
    new ResizeObserver(() => { if (host.clientWidth) redraw(); }).observe(host);

    return {
      load(fst) {
        const keep = st.fst && JSON.stringify(st.fst.scopes.map((s) => s.name)) === JSON.stringify(fst.scopes.map((s) => s.name));
        const open = new Set();
        if (keep) (function walk(items, p) { for (const it of items) if (it.type === 'scope') { if (it.open) open.add(`${p}/${it.name}`); walk(it.children, `${p}/${it.name}`); } })(st.items, '');
        // The cursor stays where it was (in time, also with another unit).
        if (keep && st.fst.timescale !== fst.timescale) st.cursor = Math.round(st.cursor * 10 ** (st.fst.timescale - fst.timescale));
        st.fst = fst;
        st.end = fst.end;
        st.items = buildItems(fst.scopes, 0, true);
        if (keep) (function walk(items, p) { for (const it of items) if (it.type === 'scope') { it.open = open.has(`${p}/${it.name}`); walk(it.children, `${p}/${it.name}`); } })(st.items, '');
        st.selected = null;
        st.cursor = Math.min(st.cursor, st.end);
        if (!keep) st.cursor = st.end;
        fit();
        if (opts.onCursor) opts.onCursor(st.cursor);
      },
      setRadix(r) { st.radix = r; redraw(); },
      setCursor,
      zoom,
      fit,
      step,
      redraw,
      get cursor() { return st.cursor; },
      get loaded() { return !!st.fst; },
      format: (item, raw) => format(item, raw, st.radix),
      // For the page: value of a variable (by FST handle) at time t.
      valueAt(handle, t = st.cursor) {
        const sig = st.fst?.signals[handle];
        return sig ? sig.values[indexAt(sig, t)] : undefined;
      },
      // For tests: the shown rows.
      rows: () => st.visible.map((it) => ({ type: it.type, name: it.name, depth: it.depth, value: it.type === 'var' ? format(it, it.sig.values[indexAt(it.sig, st.cursor)], st.radix) : null })),
    };
  }

  return { create, indexAt, timeText };
})();
if (typeof module !== 'undefined') module.exports = WaveView;
