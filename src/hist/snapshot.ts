/**
 * Generic snapshot of an object graph (history-engine-design.md §13, milestone 8): the history engine's
 * whole state, written as JSON plus binary typed arrays, and read back into live objects with their
 * classes. Shared references are kept (an object reachable twice is restored once). Classes are named by
 * their place in a registry (not by constructor names, which a minifier changes). Objects given as
 * externals (the world, the ephemeris) are written as placeholders and supplied again on restore.
 */

type Ctor = abstract new (...args: never[]) => unknown;

const TYPED = [
  Int8Array,
  Uint8Array,
  Uint8ClampedArray,
  Int16Array,
  Uint16Array,
  Int32Array,
  Uint32Array,
  Float32Array,
  Float64Array,
] as const;
type Typed = InstanceType<(typeof TYPED)[number]>;

export interface Snapshot {
  /** The graph as JSON (typed arrays point into `buffers`). */
  json: string;
  buffers: Typed[];
}

/** Pack a snapshot into one byte array: a header, the JSON, then each buffer aligned to 8 bytes. */
export function packSnapshot(s: Snapshot): Uint8Array {
  const json = new TextEncoder().encode(s.json);
  const heads = s.buffers.map((b) => [TYPED.findIndex((T) => b instanceof T), b.length]);
  const head = new TextEncoder().encode(JSON.stringify(heads));
  const align = (n: number) => Math.ceil(n / 8) * 8;
  let size = 16 + align(head.length) + align(json.length);
  for (const b of s.buffers) size += align(b.byteLength);
  const out = new Uint8Array(size);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, 0x4b455932); // "KEY2"
  dv.setUint32(4, head.length, true);
  dv.setUint32(8, json.length, true);
  let o = 16;
  out.set(head, o);
  o += align(head.length);
  out.set(json, o);
  o += align(json.length);
  for (const b of s.buffers) {
    out.set(new Uint8Array(b.buffer, b.byteOffset, b.byteLength), o);
    o += align(b.byteLength);
  }
  return out;
}

export function unpackSnapshot(bytes: Uint8Array): Snapshot {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (dv.getUint32(0) !== 0x4b455932) throw new Error("not a keyframe");
  const hl = dv.getUint32(4, true);
  const jl = dv.getUint32(8, true);
  const align = (n: number) => Math.ceil(n / 8) * 8;
  let o = 16;
  const heads = JSON.parse(new TextDecoder().decode(bytes.subarray(o, o + hl))) as [number, number][];
  o += align(hl);
  const json = new TextDecoder().decode(bytes.subarray(o, o + jl));
  o += align(jl);
  const buffers: Typed[] = [];
  for (const [t, n] of heads) {
    const T = TYPED[t]!;
    const bytesLen = n * T.BYTES_PER_ELEMENT;
    // Copy so the array owns aligned memory.
    const copy = new Uint8Array(bytesLen);
    copy.set(bytes.subarray(o, o + bytesLen));
    buffers.push(new T(copy.buffer) as Typed);
    o += align(bytesLen);
  }
  return { json, buffers };
}

/**
 * Write an object graph. `classes` lists every class whose instances may appear in it.
 *
 * Two passes: the first finds the objects reached more than once (only those get an id), and short
 * lists of numbers that repeat (kept once; each repeat is restored as its own copy, since copies are
 * changed independently). Plain objects name their keys through a table of shapes.
 */
export function snapshot(root: unknown, classes: Ctor[], externals: Record<string, object> = {}): Snapshot {
  const tagOf = new Map<object, number>(classes.map((C, k) => [C.prototype as object, k]));
  const external = new Map<object, string>(Object.entries(externals).map(([k, v]) => [v, k]));
  // Pass 1: references and repeated number lists.
  const visits = new Map<object, number>();
  const firstOf = new Map<string, object>();
  const dupOf = new Map<object, object>();
  const needId = new Set<object>();
  const stack: unknown[] = [root];
  while (stack.length) {
    const v = stack.pop();
    if (v === null || typeof v !== "object" || external.has(v)) continue;
    const n = visits.get(v);
    if (n !== undefined) {
      visits.set(v, n + 1);
      needId.add(v);
      continue;
    }
    visits.set(v, 1);
    if (ArrayBuffer.isView(v)) continue;
    if (Array.isArray(v)) {
      if (v.length > 0 && v.length < 256 && v.every((x) => typeof x === "number")) {
        const key = v.join(",");
        const src = firstOf.get(key);
        if (src) {
          dupOf.set(v, src);
          needId.add(src);
        } else firstOf.set(key, v);
        continue;
      }
      for (let k = v.length - 1; k >= 0; k--) stack.push(v[k]);
    } else if (v instanceof Map) {
      const es = [...v];
      for (let k = es.length - 1; k >= 0; k--) stack.push(es[k]![1], es[k]![0]);
    } else if (v instanceof Set) {
      const es = [...v];
      for (let k = es.length - 1; k >= 0; k--) stack.push(es[k]);
    } else {
      const ks = Object.keys(v);
      const rec = v as Record<string, unknown>;
      // A plain record of numbers, strings and fresh number lists that repeats is kept once too.
      if (Object.getPrototypeOf(v) === Object.prototype && ks.length <= 16) {
        let key: string | null = ks.join(",") + "|";
        for (const k of ks) {
          const x = rec[k];
          if (x === null || typeof x === "number" || typeof x === "string" || typeof x === "boolean")
            key += JSON.stringify(x) + ";";
          else if (
            Array.isArray(x) &&
            !visits.has(x) &&
            x.length < 256 &&
            x.every((y) => typeof y === "number")
          )
            key += `[${x.join(",")}];`;
          else {
            key = null;
            break;
          }
        }
        if (key !== null) {
          const src = firstOf.get(key);
          if (src) {
            dupOf.set(v, src);
            needId.add(src);
            continue;
          }
          firstOf.set(key, v);
        }
      }
      for (let k = ks.length - 1; k >= 0; k--) stack.push(rec[ks[k]!]);
    }
  }
  // Pass 2, in the same depth-first order, so a definition always precedes its uses.
  const ids = new Map<object, number>();
  const shapes: string[][] = [];
  const shapeOf = new Map<string, number>();
  const buffers: Typed[] = [];
  const enc = (v: unknown, path: string): unknown => {
    if (v === null || typeof v === "boolean" || typeof v === "string") return v;
    if (v === undefined) return { $u: 1 };
    if (typeof v === "number")
      return Number.isFinite(v) && !Object.is(v, -0) ? v : { $n: Object.is(v, -0) ? "-0" : String(v) };
    if (typeof v === "function") throw new Error(`snapshot: function at ${path}`);
    if (typeof v !== "object") throw new Error(`snapshot: ${typeof v} at ${path}`);
    const ext = external.get(v);
    if (ext) return { $x: ext };
    const seen = ids.get(v);
    if (seen !== undefined) return { $r: seen };
    const tag: Record<string, number> = {};
    if (needId.has(v)) {
      tag.$o = ids.size;
      ids.set(v, ids.size);
    }
    if (ArrayBuffer.isView(v)) {
      buffers.push(v as Typed);
      return { ...tag, $t: buffers.length - 1 };
    }
    const src = dupOf.get(v);
    if (src) return { ...tag, $d: ids.get(src)! };
    // Long arrays of plain numbers go binary (lossless as float64), and come back as arrays.
    if (Array.isArray(v) && v.length >= 256 && v.every((x) => typeof x === "number")) {
      buffers.push(Float64Array.from(v as number[]));
      return { ...tag, $A: buffers.length - 1 };
    }
    if (Array.isArray(v)) {
      const a = v.map((x, k) => enc(x, `${path}[${k}]`));
      return "$o" in tag ? { ...tag, $a: a } : a;
    }
    if (v instanceof Map)
      return { ...tag, $m: [...v].map(([k, x]) => [enc(k, path), enc(x, `${path}.get(${k})`)]) };
    if (v instanceof Set) return { ...tag, $s: [...v].map((x) => enc(x, path)) };
    const proto = Object.getPrototypeOf(v) as object;
    if (proto !== Object.prototype) {
      const c = tagOf.get(proto);
      if (c === undefined)
        throw new Error(`snapshot: unregistered class ${proto.constructor?.name} at ${path}`);
      tag.$c = c;
    }
    const keys = Object.keys(v);
    const sk = keys.join("\u0000");
    let shape = shapeOf.get(sk);
    if (shape === undefined) {
      shape = shapes.length;
      shapes.push(keys);
      shapeOf.set(sk, shape);
    }
    return { ...tag, $k: shape, v: keys.map((k) => enc((v as Record<string, unknown>)[k], `${path}.${k}`)) };
  };
  const body = enc(root, "root");
  return { json: JSON.stringify({ shapes, root: body }), buffers };
}

/** Read a snapshot back: objects get their registered classes' prototypes; constructors are not run. */
export function restore<T>(s: Snapshot, classes: Ctor[], externals: Record<string, object> = {}): T {
  const objs: unknown[] = [];
  const { shapes, root } = JSON.parse(s.json) as { shapes: string[][]; root: unknown };
  const dec = (v: unknown): unknown => {
    if (v === null || typeof v !== "object") return v;
    if (Array.isArray(v)) return v.map(dec);
    const o = v as Record<string, unknown>;
    if ("$u" in o) return undefined;
    if ("$n" in o) return o.$n === "-0" ? -0 : Number(o.$n);
    if ("$x" in o) {
      const x = externals[o.$x as string];
      if (!x) throw new Error(`restore: missing external ${o.$x}`);
      return x;
    }
    if ("$r" in o) return objs[o.$r as number];
    const id = o.$o as number | undefined;
    const keep = <X>(x: X): X => {
      if (id !== undefined) objs[id] = x;
      return x;
    };
    if ("$t" in o) return keep(s.buffers[o.$t as number]);
    if ("$d" in o) {
      // A copy of an earlier list or record (lists inside a record are copied too).
      const src = objs[o.$d as number];
      if (Array.isArray(src)) return keep(src.slice());
      const copy = keep({ ...(src as Record<string, unknown>) });
      for (const k of Object.keys(copy)) if (Array.isArray(copy[k])) copy[k] = (copy[k] as unknown[]).slice();
      return copy;
    }
    if ("$A" in o) return keep(Array.from(s.buffers[o.$A as number]!));
    if ("$a" in o) {
      const a: unknown[] = keep([]);
      for (const x of o.$a as unknown[]) a.push(dec(x));
      return a;
    }
    if ("$m" in o) {
      const m = keep(new Map());
      for (const [k, x] of o.$m as [unknown, unknown][]) m.set(dec(k), dec(x));
      return m;
    }
    if ("$s" in o) {
      const st = keep(new Set());
      for (const x of o.$s as unknown[]) st.add(dec(x));
      return st;
    }
    const proto = "$c" in o ? (classes[o.$c as number]!.prototype as object) : Object.prototype;
    const out = keep(Object.create(proto) as Record<string, unknown>);
    const keys = shapes[o.$k as number]!;
    const vals = o.v as unknown[];
    for (let k = 0; k < keys.length; k++) out[keys[k]!] = dec(vals[k]);
    return out;
  };
  return dec(root) as T;
}
