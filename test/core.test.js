/*
Copyright 2026 Anton Dziuin
SPDX-License-Identifier: Apache-2.0
*/
import { models } from '../examples/gallery.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { gunzipSync } from 'node:zlib';
import { readFile } from 'node:fs/promises';
import {
  cellBasis,
  decodeOctahedron,
  encodeOctahedron,
  barycentricTri,
} from '../client/projection.js';
import { unpackSparse } from '../client/sparse.js';
import { unpackDepth, validate } from '../client/index.js';
import { packDepth, within, formats } from '../server/bake.js';
test('Full sphere projection, including the octahedron fold and poles', () => {
  for (let i = 0; i <= 30; i++)
    for (let j = 0; j <= 30; j++) {
      const f = decodeOctahedron(i / 30, j / 30),
        uv = encodeOctahedron(...f);
      const decoded = decodeOctahedron(...uv);
      assert.ok(Math.hypot(...decoded.map((x, k) => x - f[k])) < 1e-6);
      const { right, up } = cellBasis(f);
      assert.ok(Math.abs(right.reduce((s, x, k) => s + x * up[k], 0)) < 1e-6);
      const { weights, cells } = barycentricTri(...uv, 13);
      assert.ok(weights.every((x) => x >= 0));
      assert.ok(Math.abs(weights.reduce((x, y) => x + y) - 1) < 1e-6);
      assert.ok(cells.flat().every((x) => x >= 0 && x < 13));
    }
});
test('Every 16-bit depth value, row resets and wraparound', () => {
  const input = Buffer.alloc(256 * 256 * 4);
  for (let i = 0; i < 65536; i++) input.writeUInt16LE((i * 4549) & 65535, i * 4);
  const output = unpackDepth(gunzipSync(packDepth(input, 256)), 256);
  for (let i = 0; i < output.length; i++) assert.equal(output[i], input.readUInt16LE(i * 4));
  assert.throws(() => unpackDepth(new Uint8Array(17), 3));
});
test('Gallery data files match manifests', async () => {
  for (const [id, { grid, side }] of Object.entries(models)) {
    const root = 'site/public/bakes/' + id + '/';
    const m = JSON.parse(await readFile(root + 'manifest.json'));
    const size = validate(m);
    assert.equal(m.grid, grid);
    assert.equal(m.side, side);
    const depth = await readFile(root + m.depth);
    assert.equal(gunzipSync(depth).length, 2 * size * size);
    const front = (await readFile(root + m.color)).length + depth.length;
    const secondary = await readFile(root + m.back.depth);
    assert.equal((await readFile(root + m.back.color)).length + secondary.length, m.back.bytes);
    assert.equal(front + m.back.bytes, m.bytes);
    assert.ok(m.back.bytes <= 0.2 * front);
    const z = unpackSparse(gunzipSync(secondary), size, m.side, m.back.sparse.step);
    assert.ok(z.some(Boolean));
    assert.throws(() => validate({ ...m, depth: '../model.glb' }));
    assert.throws(() => validate({ ...m, side: 4096 }));
  }
});
test('Model sidecar path cannot leave its folder', async () => {
  await assert.rejects(within('client', '../package.json'));
  assert.equal(new Set(formats).size, 25);
});

test('Every odd full-sphere grid interpolates within a single octahedral face', () => {
  function octPoint(u, v) {
    const f = decodeOctahedron(u, v);
    const length = Math.abs(f[0]) + Math.abs(f[1]) + Math.abs(f[2]);
    return f.map((x) => x / length);
  }
  for (let n = 2; n <= 32; n += 2) {
    for (let x = 0; x < n; x++) {
      for (let y = 0; y < n; y++) {
        for (const [a, b] of [
          [0.2, 0.4],
          [0.8, 0.6],
          [0.5, 0.5],
        ]) {
          const u = (x + a) / n,
            v = (y + b) / n;
          const { cells, weights } = barycentricTri(u, v, n + 1);
          const samples = cells.map(([i, j]) => octPoint(i / n, j / n));
          const expected = octPoint(u, v);
          for (let k = 0; k < 3; k++) {
            const p = samples.reduce((sum, sample, i) => sum + weights[i] * sample[k], 0);
            assert.ok(
              Math.abs(p - expected[k]) < 1e-10,
              `Fold crossed at ${u},${v} on grid ${n + 1}`,
            );
          }
        }
      }
    }
  }
});
