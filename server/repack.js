/*
Copyright 2026 Anton Dziuin
SPDX-License-Identifier: Apache-2.0
*/
import sharp from 'sharp';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { validate, unpackDepth } from '../client/index.js';
import { packDepth } from './bake.js';

const hash = (data) => createHash('sha256').update(data).digest('hex').slice(0, 16);

// Preserve 0 as the empty value. Quantize only the occluded surface.
// For a 2x2 block, pick the frontmost cluster and average only nearby
// depths, otherwise downsampling blends unrelated surfaces across gaps.
export function reduceBack(rgba, z, front, width, scale) {
  if (
    ![1, 2].includes(scale) ||
    width % scale ||
    z.length !== width * width ||
    front.length !== z.length ||
    rgba.length !== 4 * z.length
  )
    throw Error('Invalid layer input');
  const color = Buffer.alloc(rgba.length / (scale * scale)),
    raw = Buffer.alloc(color.length);
  const delta = scale === 1 ? [0] : [0, 1, width, width + 1];
  let count = 0;
  for (let y = 0, d = 0; y < width; y += scale) {
    for (let x = 0; x < width; x += scale, d += 4) {
      const i = y * width + x;
      let nearest = 0;
      for (const off of delta) nearest = Math.max(nearest, z[i + off]);
      if (!nearest) continue;
      let n = 0,
        r = 0,
        g = 0,
        b = 0,
        sum = 0,
        limit = 65535;
      for (const off of delta) {
        const j = i + off;
        if (!z[j] || nearest - z[j] > 768) continue;
        n++;
        sum += z[j];
        limit = Math.min(limit, front[j]);
        r += rgba[4 * j];
        g += rgba[4 * j + 1];
        b += rgba[4 * j + 2];
      }
      if (n < scale || limit < 2) continue;
      const q = Math.min(limit - 1, Math.max(1, 16 * Math.round(sum / (16 * n))));
      raw.writeUInt16LE(q, d);
      color[d] = Math.round(r / n);
      color[d + 1] = Math.round(g / n);
      color[d + 2] = Math.round(b / n);
      color[d + 3] = 255;
      count++;
    }
  }
  return { raw, color, count };
}

// Offline conversion only. Source is a trusted, full-resolution 2-layer
// Octaveil bake. Write to a distinct output folder, leaving it intact.
export async function repack(input, output, scale = 2) {
  if (resolve(input) === resolve(output)) throw Error('Use a separate output folder');
  const m = JSON.parse(await readFile(join(input, 'manifest.json'), 'utf8'));
  const width = validate(m);
  if (!m.back || (m.back.side ?? m.side) !== m.side || ![1, 2].includes(scale) || m.side % scale)
    throw Error('Expected a full second layer with side divisible by scale');
  const load = (name) => readFile(join(input, name));
  const [color, depth, backColor, backDepth] = await Promise.all(
    [m.color, m.depth, m.back.color, m.back.depth].map(load),
  );
  const decode = (data) =>
    unpackDepth(gunzipSync(data, { maxOutputLength: 2 * width * width }), width);
  const rgba = await sharp(backColor, { limitInputPixels: width * width })
    .ensureAlpha()
    .raw()
    .toBuffer();
  const reduced = reduceBack(rgba, decode(backDepth), decode(depth), width, scale);
  await mkdir(output, { recursive: true });
  const save = (key, bytes) => writeFile(join(output, key), bytes);
  await Promise.all([save(m.color, color), save(m.depth, depth)]);
  m.bytes = color.length + depth.length;
  delete m.back;
  if (reduced.count) {
    const size = width / scale;
    const z = packDepth(reduced.raw, size);
    const c = await sharp(reduced.color, { raw: { width: size, height: size, channels: 4 } })
      .webp({ quality: 75, alphaQuality: 100, effort: 4 })
      .toBuffer();
    m.back = {
      side: m.side / scale,
      color: 'color-' + hash(c) + '.webp',
      depth: 'depth-' + hash(z) + '.ovz',
      bytes: z.length + c.length,
    };
    m.bytes += m.back.bytes;
    await Promise.all([save(m.back.color, c), save(m.back.depth, z)]);
  }
  const pending = join(output, '.repack-' + process.pid + '.tmp');
  await writeFile(pending, JSON.stringify(m, null, 2) + '\n');
  await rename(pending, join(output, 'manifest.json'));
  return m;
}
