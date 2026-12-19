/*
Copyright 2026 Anton Dziuin
SPDX-License-Identifier: Apache-2.0
*/
import { gunzipSync, gzipSync } from 'node:zlib';
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { unpackDepth, validate } from '../client/index.js';
import { predict } from '../client/sparse.js';
import { visibility } from './visibility.js';
const hash = (data) => createHash('sha256').update(data).digest('hex').slice(0, 16);

export function scores(hits, w, side) {
  const mark = new Uint16Array(w * w);
  for (let i = 0; i < mark.length; i++) {
    const a = hits[2 * i],
      b = hits[2 * i + 1],
      v = a + b;
    if (!v || i % side === side - 1 || Math.floor(i / w) % side === side - 1) continue;
    mark[i + 1] = Math.max(mark[i + 1], v);
    mark[i + w] = Math.max(mark[i + w], v);
    if (a) mark[i] = Math.max(mark[i], v);
    if (b) mark[i + w + 1] = Math.max(mark[i + w + 1], v);
  }
  return mark;
}

export function packSparse(z, w, side, step) {
  const n = w * w,
    base = Math.ceil(n / 8);
  let count = 0;
  for (let i = 0; i < n; i++) if (z[i]) count++;
  const raw = Buffer.alloc(base + 2 * count);
  for (let i = 0, k = 0; i < n; i++) {
    if (!z[i]) continue;
    raw[i >> 3] |= 1 << (i & 7);
    const d = (z[i] - predict(z, i, w, side)) / step;
    const v = (d << 1) ^ (d >> 31);
    raw[base + k] = v & 255;
    raw[base + count + k] = v >>> 8;
    k++;
  }
  return gzipSync(raw, { level: 7 });
}

export function sparseColors(color, z, w, side, scale) {
  const n = w / scale,
    tile = side / scale;
  const rgb = Buffer.alloc(n * n * 3),
    valid = new Uint8Array(n * n);
  for (let y = 0; y < w; y += scale)
    for (let x = 0; x < w; x += scale) {
      let sum = 0,
        r = 0,
        g = 0,
        b = 0;
      for (let dy = 0; dy < scale; dy++)
        for (let dx = 0; dx < scale; dx++) {
          const i = (y + dy) * w + x + dx;
          if (!z[i]) continue;
          sum++;
          r += color[4 * i];
          g += color[4 * i + 1];
          b += color[4 * i + 2];
        }
      if (!sum) continue;
      const j = (y / scale) * n + x / scale;
      valid[j] = 1;
      rgb[j * 3] = Math.round(r / sum);
      rgb[j * 3 + 1] = Math.round(g / sum);
      rgb[j * 3 + 2] = Math.round(b / sum);
    }
  // Bilinear filtering reads one texel past a retained triangle.
  for (let j = 0; j < n * n; j++) {
    if (!valid[j]) continue;
    const x = j % tile,
      y = Math.floor(j / n) % tile;
    for (let dy = y ? -1 : 0; dy <= (y < tile - 1 ? 1 : 0); dy++)
      for (let dx = x ? -1 : 0; dx <= (x < tile - 1 ? 1 : 0); dx++) {
        const k = j + dy * n + dx;
        if (!valid[k]) {
          rgb[3 * k] = rgb[3 * j];
          rgb[3 * k + 1] = rgb[3 * j + 1];
          rgb[3 * k + 2] = rgb[3 * j + 2];
        }
      }
  }
  return rgb;
}
export async function prepare(input, { hits, samples = 8, size = 416 } = {}) {
  const meta = JSON.parse(await readFile(join(input, 'manifest.json'), 'utf8'));
  const w = validate(meta);
  if (!meta.back || meta.back.sparse || (meta.back.side ?? meta.side) !== meta.side)
    throw Error('Expected full-resolution LDI input');
  const load = (f) => readFile(join(input, f));
  const [color, depth, c, z] = await Promise.all(
    [meta.color, meta.depth, meta.back.color, meta.back.depth].map(load),
  );
  if (!hits)
    hits = await visibility({
      front: depth,
      back: z,
      grid: meta.grid,
      side: meta.side,
      samples,
      size,
    });
  if (hits.length !== 2 * w * w) throw Error('Incomplete votes');
  const rgba = await sharp(c, { limitInputPixels: w * w })
    .ensureAlpha()
    .raw()
    .toBuffer();
  const decode = (b) => unpackDepth(gunzipSync(b, { maxOutputLength: 2 * w * w }), w);
  return {
    meta,
    w,
    color,
    depth,
    front: decode(depth),
    back: decode(z),
    rgba,
    mark: scores(hits, w, meta.side),
  };
}
export async function encode(data, { threshold = 1, step = 32, scale = 2, quality = 75 } = {}) {
  const { meta, w, front, back, rgba, mark } = data,
    side = meta.side;
  if (
    ![1, 2, 4].includes(scale) ||
    side % scale ||
    ![16, 32, 64, 128].includes(step) ||
    !Number.isInteger(threshold) ||
    threshold < 1
  )
    throw Error('Unsupported sparse profile');
  const z = new Uint16Array(w * w);
  let count = 0;
  for (let i = 0; i < z.length; i++)
    if (mark[i] >= threshold && back[i]) {
      z[i] =
        step * Math.min(Math.floor((front[i] - 1) / step), Math.max(1, Math.round(back[i] / step)));
      if (z[i]) count++;
    }
  if (!count) return null;
  const depth = packSparse(z, w, side, step);
  const rgb = sparseColors(rgba, z, w, side, scale);
  const color = await sharp(rgb, { raw: { width: w / scale, height: w / scale, channels: 3 } })
    .webp({ quality, effort: 4 })
    .toBuffer();
  const part = {
    side,
    color: 'color-' + hash(color) + '.webp',
    depth: 'depth-' + hash(depth) + '.ovz',
    bytes: color.length + depth.length,
    sparse: { step, scale },
  };
  return { part, depth, color, count };
}
export async function save(data, variant, output) {
  const { meta, color, depth } = data;
  const m = { ...meta, bytes: color.length + depth.length };
  delete m.back;
  await mkdir(output, { recursive: true });
  const store = (f, b) => writeFile(join(output, f), b);
  await Promise.all([store(m.color, color), store(m.depth, depth)]);
  if (variant) {
    m.back = variant.part;
    m.bytes += m.back.bytes;
    await Promise.all([store(m.back.color, variant.color), store(m.back.depth, variant.depth)]);
  }
  const tmp = join(output, '.sparse-' + process.pid + '.tmp');
  await writeFile(tmp, JSON.stringify(m, null, 2) + '\n');
  await rename(tmp, join(output, 'manifest.json'));
  return m;
}

// Deterministic quality ladder. Compare actual byte counts to the front
// payload, independently for every model. No GLB or test camera input.
const ladder = [
  [1, 16, 1, 75],
  [1, 16, 2, 75],
  [2, 32, 2, 75],
  [3, 64, 4, 65],
  [6, 64, 4, 65],
  [10, 64, 4, 65],
  [18, 64, 4, 65],
  [28, 64, 4, 65],
  [48, 64, 4, 65],
  [80, 64, 4, 65],
  [128, 64, 4, 65],
  [192, 64, 4, 65],
  [256, 64, 4, 65],
  [400, 64, 4, 65],
];
export async function sparse(input, targets, options = {}) {
  if (
    !targets.length ||
    targets.some(
      (t) => !Number.isFinite(t.percent) || t.percent <= 0 || resolve(t.output) === resolve(input),
    ) ||
    new Set(targets.map((t) => resolve(t.output))).size !== targets.length
  )
    throw Error('Use distinct output directories and positive budgets');
  const start = performance.now();
  const data = await prepare(input, { samples: 20, size: 576, ...options });
  const prepared = performance.now();
  const base = data.color.length + data.depth.length,
    results = [];
  const pending = targets.slice().sort((a, b) => a.percent - b.percent);
  async function emit(variant, profile) {
    const { percent, output } = pending.pop();
    const manifest = await save(data, variant, output);
    results.push({
      percent,
      profile,
      bytes: manifest.bytes,
      base,
      vertices: variant?.count ?? 0,
      prepareMs: Math.round(prepared - start),
      elapsedMs: Math.round(performance.now() - start),
    });
  }
  const maxScale = data.meta.side % 4 === 0 ? 4 : data.meta.side % 2 === 0 ? 2 : 1;
  for (const [threshold, step, target, quality] of ladder) {
    const profile = { threshold, step, scale: Math.min(target, maxScale), quality };
    const variant = await encode(data, profile);
    if (!variant) break;
    while (pending.length && variant.part.bytes * 100 <= base * pending.at(-1).percent)
      await emit(variant, profile);
    if (!pending.length) break;
  }
  while (pending.length) await emit(null, null);
  return results;
}
