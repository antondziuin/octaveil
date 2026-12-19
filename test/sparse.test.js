/*
Copyright 2026 Anton Dziuin
SPDX-License-Identifier: Apache-2.0
*/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gunzipSync } from 'node:zlib';
import { packSparse, scores, sparse } from '../server/sparse.js';
import { unpackSparse } from '../client/sparse.js';
import { validate } from '../client/index.js';
import { readFile } from 'node:fs/promises';

test('Bit mask and signed prediction residuals preserve sparse depths across tiles', () => {
  for (const side of [17, 32, 79])
    for (const step of [16, 32, 64, 128]) {
      const width = side * 3;
      const z = Uint16Array.from({ length: width * width }, (_, i) =>
        i % 3 === 1 ? 0 : ((i * 239 + 17) % (65536 / step)) * step,
      );
      z[0] = 65536 - step;
      z[1] = step;
      z[2] = 65536 - step;
      const data = gunzipSync(packSparse(z, width, side, step));
      assert.deepEqual(unpackSparse(data, width, side, step), z);
      assert.throws(() => unpackSparse(data.subarray(0, data.length - 2), width, side, step));
      assert.throws(() => unpackSparse(Buffer.concat([data, Buffer.alloc(2)]), width, side, step));
    }
});
test('Trace votes select the correct vertices without crossing a tile edge', () => {
  const votes = new Uint8Array(2 * 64);
  votes[0] = 5;
  votes[2 * 2 + 1] = 9;
  votes[2 * 3] = 1;
  votes[2 * 24] = 7;
  const marks = scores(votes, 8, 4);
  assert.deepEqual(
    [...marks.entries()].filter(([, v]) => v),
    [
      [0, 5],
      [1, 5],
      [3, 9],
      [8, 5],
      [10, 9],
      [11, 9],
    ],
  );
});
test('Sparse metadata is bounded and outputs never replace the input folder', async () => {
  const m = JSON.parse(await readFile('site/public/bakes/watch/manifest.json'));
  const back = { color: m.color, depth: m.depth, side: m.side, sparse: { step: 16, scale: 2 } };
  assert.equal(validate({ ...m, back }), m.grid * m.side);
  for (const sp of [{ step: 0, scale: 2 }, { step: 32, scale: 5 }, { step: 1, scale: 1 }, null]) {
    assert.throws(() => validate({ ...m, back: { ...back, sparse: sp } }));
  }
  await assert.rejects(sparse('src', [{ output: './src', percent: 20 }]), /distinct/);
  await assert.rejects(sparse('src', [{ output: 'elsewhere', percent: -1 }]), /positive/);
});
