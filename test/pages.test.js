/*
Copyright 2026 Anton Dziuin
SPDX-License-Identifier: Apache-2.0
*/
import test from 'node:test';
import assert from 'node:assert/strict';
import { planPages, packPages } from '../client/pages.js';

test('Sparse pages preserve all depths, partial tiles and color filter neighborhoods', () => {
  for (const scale of [1, 2, 4]) {
    const w = 132,
      cw = w / scale;
    const depth = new Uint16Array(w * w);
    const rgba = Uint32Array.from({ length: cw * cw }, (_, i) => 0xff000000 + i);
    for (const y of [0, 7, 8, 37, w - 1]) {
      for (const x of [0, 7, 8, 57, w - 1]) depth[y * w + x] = 1 + y * w + x;
    }
    depth[0] = 65535;
    const plan = planPages(depth, w, scale, true);
    const { n, cols, ids, stride } = plan;
    const { z, colors } = packPages(plan, depth, rgba);
    assert.equal(n, 17);
    assert.equal(z.byteLength + ids.byteLength, plan.depthBytes);
    assert.equal(colors.byteLength, plan.colorBytes);
    const pixels = new Uint32Array(colors.buffer);
    for (let y = 0; y < w; y++) {
      for (let x = 0; x < w; x++) {
        const id = ids[(y >> 3) * n + (x >> 3)];
        const at = ((Math.floor(id / cols) * 8 + (y % 8)) * cols + (id % cols)) * 8 + (x % 8);
        assert.equal(z[at], depth[y * w + x]);
      }
    }
    for (const [index, id] of ids.entries()) {
      if (!id) continue;
      for (let j = 0; j < stride; j++)
        for (let i = 0; i < stride; i++) {
          const bound = (v) => Math.min(cw - 1, Math.max(v, 0));
          const x = bound(((index % n) * 8) / scale + i - 1);
          const y = bound((Math.floor(index / n) * 8) / scale + j - 1);
          const at = ((Math.floor(id / cols) * stride + j) * cols + (id % cols)) * stride + i;
          assert.equal(pixels[at], rgba[y * cw + x]);
        }
    }
    const strict = planPages(depth, w, scale, false);
    assert.equal(packPages(strict, depth).colors, null);
    assert.equal(strict.colorBytes, rgba.byteLength);
    assert.throws(() => packPages(plan, depth), /colors/);
  }
});

test('Dense fallback covers unprofitable layouts and page ID overflow', () => {
  assert.equal(planPages(new Uint16Array(64 * 64).fill(1), 64, 1), null);
  const z = new Uint16Array(2056 * 2056);
  for (let y = 0; y < 2048; y += 8) for (let x = 0; x < 2048; x += 8) z[y * 2056 + x] = 1;
  assert.equal(planPages(z, 2056, 1), null);
  assert.throws(() => planPages(z, 2055, 1), /dimensions/);
  const empty = planPages(new Uint16Array(96 * 96), 96, 1);
  assert.equal(empty.count, 1);
  const half = new Uint16Array(96 * 96);
  half.fill(1, 0, half.length / 2);
  assert.equal(planPages(half, 96, 4).packColor, false);
});
