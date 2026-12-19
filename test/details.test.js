/*
Copyright 2026 Anton Dziuin
SPDX-License-Identifier: Apache-2.0
*/
import assert from 'node:assert/strict';
import test from 'node:test';
import { collectDetails } from '../client/details.js';
import { binaryAlpha, prepareCutouts } from '../server/cutout.js';

test('classify cutouts without treating solid textures or graded alpha as masks', () => {
  const pixels = (...alphas) => new Uint8Array(alphas.flatMap((a) => [255, 64, 0, a]));
  assert.ok(binaryAlpha(pixels(1, 0, 252, 255)));
  assert.equal(binaryAlpha(pixels(255, 255, 255)), false);
  assert.equal(binaryAlpha(pixels(0, 80, 170, 255)), false);
  assert.equal(binaryAlpha(pixels(0, 0, 0)), false);
});

test('skip materials with independent transparency or inaccessible color data', () => {
  const original = {
    transparent: true,
    depthWrite: false,
    isMeshStandardMaterial: true,
    opacity: 1,
    map: { image: { width: 4, height: 4 } },
  };
  const materials = [
    { opacity: 0.5 },
    { transmission: 1 },
    { alphaMap: {} },
    { depthWrite: true },
    { map: { ...original.map, isCompressedTexture: true } },
  ].map((m) => ({ ...original, ...m }));
  const expected = structuredClone(materials);
  prepareCutouts({ traverseVisible: (visit) => visit({ isMesh: true, material: materials }) });
  assert.deepEqual(materials, expected);
});

test('recover one- and two-texel ridges without sampling adjacent views or solid interiors', () => {
  const side = 16,
    grid = 3,
    width = side * grid;
  const depth = new Uint16Array(width * width);
  for (let y = 0; y < side; ++y) {
    const p = (side + y) * width + side;
    depth[p] = 32768;
    depth[p + 3] = 32768;
    depth[p + 6] = depth[p + 7] = 32768;
    depth.fill(32768, p + 10, p + 15);
  }
  const data = collectDetails(depth, grid, side);
  assert.equal(data.length, 5 * 3 * (side - 4));
  for (let i = 0; i < data.length; i += 5) {
    const x = data[i + 3],
      y = data[i + 4];
    assert.ok([19, 22, 23].includes(x));
    assert.equal(y < 0, x === 19);
    const row = y < 0 ? -1 - y : y;
    assert.ok(depth[row * width + x] > 0);
    // The central cell looks along +Y, with -Z up.
    assert.equal(data[i + 1], 0);
    assert.equal(data[i + 2], Math.round((1 - (2 * (row - side + 0.5)) / side) * 32767));
  }
  depth.fill(32768);
  assert.equal(collectDetails(depth, grid, side).length, 0);
});

test('a dense adversarial pattern falls back to the normal surface within the point budget', () => {
  const side = 256,
    grid = 4,
    w = side * grid;
  const depth = new Uint16Array(w * w);
  for (let i = 0; i < depth.length; i += 4) depth[i] = 32768;
  assert.equal(collectDetails(depth, grid, side), null);
});
