/*
Copyright 2026 Anton Dziuin
SPDX-License-Identifier: Apache-2.0
*/
import { bake } from '../server/bake.js';
import { repack } from '../server/repack.js';
import { sparse } from '../server/sparse.js';

for (const [id, grid, side] of [
  ['island', 11, 372],
  ['rover', 13, 312],
  ['watch', 11, 372],
]) {
  const full = 'output/' + id + '-full';
  const q75 = 'output/' + id + '-q75';
  const output = 'site/public/bakes/' + id;
  await bake('site/public/models/' + id + '.glb', full, { grid, side, quality: 96, layers: 2 });
  await repack(full, q75, 1);
  console.log(id, await sparse(q75, [{ output, percent: 20 }]));
}
