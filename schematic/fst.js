// FST reader for vhdl-schematic.html: the subset GHDL writes (gzip-wrapped
// file, header, geometry, hierarchy compressed with gzip or LZ4, value change
// blocks of the dynamic alias kinds packed with LZ4 or zlib). Follows the
// reader in GTKWave's fstapi.c (MIT), which GHDL bundles in src/grt/fst.
// Fst.read(bytes) -> { timescale, start, end, scopes, signals }:
//   scopes: tree of { name, type, component, scopes, vars },
//   vars: { name, handle, length, type, direction, enumTable },
//   signals[handle]: { times: [time], values: [string] } (VCD characters,
//   e.g. '0', '1', 'X' or '0101'; reals as decimal text).
const Fst = (() => {
  const BL = { HDR: 0, VCDATA: 1, BLACKOUT: 2, GEOM: 3, HIER: 4, VCDATA_DYN_ALIAS: 5, HIER_LZ4: 6, HIER_LZ4DUO: 7, VCDATA_DYN_ALIAS2: 8, ZWRAPPER: 254, SKIP: 255 };
  const ST = { ATTRBEGIN: 252, ATTREND: 253, SCOPE: 254, UPSCOPE: 255 };
  const VT_REAL = new Set([3, 4, 13, 29]); // real, real parameter, realtime, shortreal
  const RCV = 'xzhuwl-?';

  async function inflate(data, format) {
    const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream(format));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  // LZ4 block format, output of known length.
  function lz4(src, outLen) {
    const out = new Uint8Array(outLen);
    let i = 0;
    let o = 0;
    while (i < src.length && o < outLen) {
      const token = src[i++];
      let lit = token >> 4;
      if (lit === 15) { let b; do { b = src[i++]; lit += b; } while (b === 255); }
      out.set(src.subarray(i, i + lit), o);
      i += lit;
      o += lit;
      if (o >= outLen || i >= src.length) break;
      const offset = src[i] | (src[i + 1] << 8);
      i += 2;
      let len = token & 15;
      if (len === 15) { let b; do { b = src[i++]; len += b; } while (b === 255); }
      len += 4;
      for (let p = o - offset, k = 0; k < len && o < outLen; k++) out[o++] = out[p++];
    }
    if (o !== outLen) throw new Error(`LZ4: ${o} of ${outLen} bytes`);
    return out;
  }

  class Reader {
    constructor(b, pos = 0) { this.b = b; this.pos = pos; }
    u8() { return this.b[this.pos++]; }
    u64() {
      let v = 0;
      for (let k = 0; k < 8; k++) v = v * 256 + this.b[this.pos++];
      return v;
    }
    varint() { // unsigned LEB128
      let v = 0;
      let mul = 1;
      for (;;) {
        const byte = this.b[this.pos++];
        v += (byte & 0x7f) * mul;
        if (!(byte & 0x80)) return v;
        mul *= 128;
      }
    }
    svarint() { // signed LEB128
      let v = 0;
      let mul = 1;
      let byte;
      do {
        byte = this.b[this.pos++];
        v += (byte & 0x7f) * mul;
        mul *= 128;
      } while (byte & 0x80);
      if (byte & 0x40) v -= mul;
      return v;
    }
    cstr() {
      const start = this.pos;
      while (this.b[this.pos]) this.pos++;
      const s = new TextDecoder().decode(this.b.subarray(start, this.pos));
      this.pos++;
      return s;
    }
  }
  const u64At = (b, p) => new Reader(b, p).u64();

  function parseHierarchy(h) {
    const r = new Reader(h);
    const root = { name: '', type: -1, component: '', scopes: [], vars: [] };
    const stack = [root];
    const enumTables = new Map();
    let pendingEnum = null;
    let handle = 0;
    while (r.pos < h.length) {
      const tag = r.u8();
      if (tag === ST.SCOPE) {
        const scope = { type: r.u8(), name: r.cstr(), component: r.cstr(), scopes: [], vars: [] };
        stack[stack.length - 1].scopes.push(scope);
        stack.push(scope);
      } else if (tag === ST.UPSCOPE) {
        if (stack.length > 1) stack.pop();
      } else if (tag === ST.ATTRBEGIN) {
        const type = r.u8();
        const subtype = r.u8();
        const name = r.cstr();
        const arg = r.varint();
        if (type === 0 && subtype === 7) { // FST_AT_MISC, FST_MT_ENUMTABLE
          if (name) {
            // "type count literal... value..." (escaped like C strings)
            const parts = name.split(' ');
            const n = Number(parts[1]);
            const lits = parts.slice(2, 2 + n);
            const vals = parts.slice(2 + n, 2 + 2 * n);
            enumTables.set(arg, { name: parts[0], map: new Map(vals.map((v, i) => [v, lits[i]])) });
          } else {
            pendingEnum = arg;
          }
        }
      } else if (tag === ST.ATTREND) {
        // nothing to do
      } else if (tag <= 29) {
        const v = { type: tag, direction: r.u8(), name: r.cstr() };
        v.length = r.varint();
        if (tag === 11) v.length = (v.length - 2) / 3; // VCD port
        const alias = r.varint();
        v.handle = alias || ++handle;
        if (pendingEnum !== null) {
          v.enumTable = enumTables.get(pendingEnum) || null;
          pendingEnum = null;
        }
        stack[stack.length - 1].vars.push(v);
      } else {
        break;
      }
    }
    return root;
  }

  // Changes of one signal: entries until the data ends.
  function decodeSignal(data, len, isReal, times, sig, firstIndex) {
    const r = new Reader(data);
    let ti = firstIndex;
    let first = true;
    while (r.pos < data.length) {
      const vli = r.varint();
      let value;
      let delta;
      if (len === 1) {
        if (!(vli & 1)) { value = String((vli >> 1) & 1); delta = vli >>> 2; } else { value = RCV[(vli >> 1) & 7]; delta = vli >>> 4; }
      } else if (isReal) {
        delta = Math.floor(vli / 2);
        if (vli & 1) {
          value = String(new DataView(data.buffer, data.byteOffset + r.pos, 8).getFloat64(0, true));
          r.pos += 8;
        } else {
          value = String(data[r.pos]);
          r.pos += 1;
        }
      } else if (len === 0) {
        delta = Math.floor(vli / 2);
        const n = r.varint();
        value = new TextDecoder().decode(data.subarray(r.pos, r.pos + n));
        r.pos += n;
      } else {
        delta = Math.floor(vli / 2);
        if (!(vli & 1)) {
          let s = '';
          for (let j = 0; j < len; j++) s += (data[r.pos + (j >> 3)] >> (7 - (j & 7))) & 1;
          r.pos += Math.ceil(len / 8);
          value = s;
        } else {
          value = new TextDecoder().decode(data.subarray(r.pos, r.pos + len));
          r.pos += len;
        }
      }
      ti = first ? firstIndex + delta : ti + delta;
      first = false;
      push(sig, times[ti], value);
    }
  }
  function push(sig, t, value) {
    const n = sig.times.length;
    if (n && sig.times[n - 1] === t) sig.values[n - 1] = value;
    else if (!n || sig.values[n - 1] !== value) { sig.times.push(t); sig.values.push(value); }
  }

  async function readBlock(b, s, seclen, type, geom, signals, isFirst) {
    // s: position of the section length (after the type byte)
    const beg = u64At(b, s + 8);
    const tUclen = u64At(b, s + seclen - 24);
    const tClen = u64At(b, s + seclen - 16);
    const tItems = u64At(b, s + seclen - 8);
    let tdata = b.subarray(s + seclen - 24 - tClen, s + seclen - 24);
    if (tClen !== tUclen) tdata = await inflate(tdata, 'deflate');
    const times = [];
    const tr = new Reader(tdata);
    let t = 0;
    for (let k = 0; k < tItems; k++) { t += tr.varint(); times.push(t); }

    const r = new Reader(b, s + 32);
    const fUclen = r.varint();
    const fClen = r.varint();
    const fMax = r.varint();
    if (isFirst) {
      let frame = b.subarray(r.pos, r.pos + fClen);
      if (fClen !== fUclen) frame = await inflate(frame, 'deflate');
      let off = 0;
      for (let i = 0; i < fMax; i++) {
        const len = geom.lens[i];
        if (len === 0 && !geom.real[i]) continue;
        const n = geom.real[i] ? 8 : len;
        const raw = frame.subarray(off, off + n);
        off += n;
        const value = geom.real[i] ? String(new DataView(raw.buffer, raw.byteOffset, 8).getFloat64(0, true))
          : new TextDecoder().decode(raw);
        push(signals[i + 1], beg, value);
      }
    }
    r.pos += fClen;
    const vcMax = r.varint();
    const vcStart = r.pos;
    const pack = String.fromCharCode(b[vcStart]);

    const indxPntr = s + seclen - 24 - tClen - 8;
    const chainClen = u64At(b, indxPntr);
    const indxPos = indxPntr - chainClen;
    const cr = new Reader(b.subarray(indxPos, indxPntr));
    const table = [];
    const lens = [];
    let idx = 0;
    let pidx = 0;
    let pval = 0;
    let prevAlias = 0;
    if (type === BL.VCDATA_DYN_ALIAS2) {
      while (cr.pos < chainClen) {
        if (cr.b[cr.pos] & 1) {
          const sh = Math.floor(cr.svarint() / 2);
          if (sh > 0) {
            pval += sh;
            table[idx] = pval;
            if (idx) lens[pidx] = pval - table[pidx];
            pidx = idx++;
          } else if (sh < 0) {
            table[idx] = 0;
            lens[idx] = prevAlias = sh;
            idx++;
          } else {
            table[idx] = 0;
            lens[idx] = prevAlias;
            idx++;
          }
        } else {
          const n = Math.floor(cr.varint() / 2);
          for (let k = 0; k < n; k++) { table[idx] = 0; lens[idx] = 0; idx++; }
        }
      }
    } else {
      while (cr.pos < chainClen) {
        let val = cr.varint();
        if (!val) {
          val = cr.varint();
          table[idx] = 0;
          lens[idx] = -val;
          idx++;
        } else if (val & 1) {
          pval += Math.floor(val / 2);
          table[idx] = pval;
          if (idx) lens[pidx] = pval - table[pidx];
          pidx = idx++;
        } else {
          const n = Math.floor(val / 2);
          for (let k = 0; k < n; k++) { table[idx] = 0; lens[idx] = 0; idx++; }
        }
      }
    }
    table[idx] = indxPos - vcStart;
    lens[pidx] = table[idx] - table[pidx];
    for (let i = 0; i < idx; i++) {
      if (lens[i] < 0 && !table[i]) {
        const a = -lens[i] - 1;
        if (a < i) { table[i] = table[a]; lens[i] = lens[a]; }
      }
    }
    for (let i = 0; i < Math.min(idx, vcMax); i++) {
      if (!table[i]) continue;
      const dr = new Reader(b, vcStart + table[i]);
      const ulen = dr.varint();
      const skip = dr.pos - (vcStart + table[i]);
      const src = b.subarray(dr.pos, vcStart + table[i] + lens[i]);
      let data;
      if (!ulen) data = src;
      else if (pack === '4') data = lz4(src, ulen);
      else if (pack === 'Z') data = await inflate(src, 'deflate');
      else throw new Error(`FST: pack type ${pack} not supported`);
      void skip;
      decodeSignal(data, geom.lens[i], geom.real[i], times, signals[i + 1], 0);
    }
  }

  async function read(input) {
    let b = input instanceof Uint8Array ? input : new Uint8Array(input);
    if (b[0] === BL.ZWRAPPER) b = await inflate(b.subarray(17), 'gzip');
    const out = { timescale: -9, start: 0, end: 0, scopes: [], signals: [] };
    const vcBlocks = [];
    let geom = null;
    let hier = null;
    for (let pos = 0; pos < b.length;) {
      const type = b[pos];
      const seclen = u64At(b, pos + 1);
      const s = pos + 1;
      if (type === BL.HDR) {
        out.start = u64At(b, s + 8);
        out.end = u64At(b, s + 16);
        out.timescale = (b[s + 8 * 8 + 8] << 24) >> 24;
      } else if (type === BL.GEOM) {
        const uclen = u64At(b, s + 8);
        const maxhandle = u64At(b, s + 16);
        let data = b.subarray(s + 24, s + seclen);
        if (seclen - 24 !== uclen) data = await inflate(data, 'deflate');
        const r = new Reader(data);
        geom = { lens: [], real: [] };
        for (let i = 0; i < maxhandle; i++) {
          const v = r.varint();
          geom.real.push(v === 0);
          geom.lens.push(v === 0 ? 8 : v === 0xffffffff ? 0 : v);
        }
      } else if (type === BL.HIER) {
        const uclen = u64At(b, s + 8);
        hier = (await inflate(b.subarray(s + 16, s + seclen), 'gzip')).subarray(0, uclen);
      } else if (type === BL.HIER_LZ4) {
        hier = lz4(b.subarray(s + 16, s + seclen), u64At(b, s + 8));
      } else if (type === BL.HIER_LZ4DUO) {
        const r = new Reader(b, s + 16);
        const uclen2 = r.varint();
        hier = lz4(lz4(b.subarray(r.pos, s + seclen), uclen2), u64At(b, s + 8));
      } else if (type === BL.VCDATA || type === BL.VCDATA_DYN_ALIAS || type === BL.VCDATA_DYN_ALIAS2) {
        vcBlocks.push({ s, seclen, type });
      } else if (type === BL.SKIP) {
        throw new Error('FST: file not complete');
      }
      pos = s + seclen;
    }
    if (!geom || !hier) throw new Error('FST: no geometry or hierarchy');
    const root = parseHierarchy(hier);
    out.scopes = root.scopes;
    // Reals by variable type too (the geometry only knows lengths).
    (function mark(scopes) {
      for (const sc of scopes) {
        for (const v of sc.vars) if (VT_REAL.has(v.type) && v.handle <= geom.real.length) geom.real[v.handle - 1] = true;
        mark(sc.scopes);
      }
    })(root.scopes);
    for (let h = 1; h <= geom.lens.length; h++) out.signals[h] = { times: [], values: [] };
    for (const [k, blk] of vcBlocks.entries()) await readBlock(b, blk.s, blk.seclen, blk.type, geom, out.signals, k === 0);
    return out;
  }

  return { read, lz4 };
})();
if (typeof module !== 'undefined') module.exports = Fst;
