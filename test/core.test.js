/*
Copyright 2026 Anton Dziuin
SPDX-License-Identifier: Apache-2.0
*/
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
  for (const id of ['island', 'rover', 'watch']) {
    const root = 'site/public/bakes/' + id + '/';
    const m = JSON.parse(await readFile(root + 'manifest.json'));
    const size = validate(m);
    const depth = await readFile(root + m.depth);
    assert.equal(gunzipSync(depth).length, 2 * size * size);
    assert.equal((await readFile(root + m.color)).length + depth.length, m.bytes);
    assert.throws(() => validate({ ...m, depth: '../model.glb' }));
    assert.throws(() => validate({ ...m, side: 4096 }));
  }
});
test('Model sidecar path cannot leave its folder', async () => {
  await assert.rejects(within('client', '../package.json'));
  assert.equal(new Set(formats).size, 25);
});
