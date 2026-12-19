/*
Copyright 2026 Anton Dziuin
SPDX-License-Identifier: Apache-2.0
*/
import { bake } from '../server/bake.js';
import { repack } from '../server/repack.js';
import { sparse } from '../server/sparse.js';
import { models } from './gallery.js';

const requested = process.argv.slice(2);
for (const id of requested) {
  if (!Object.hasOwn(models, id)) throw Error('Unknown example: ' + id);
}
for (const id of requested.length ? new Set(requested) : Object.keys(models)) {
  const { grid, side } = models[id];
  const full = 'output/' + id + '-full';
  const q75 = 'output/' + id + '-q75';
  const output = 'site/public/bakes/' + id;
  await bake('site/public/models/' + id + '.glb', full, { grid, side, quality: 96, layers: 2 });
  await repack(full, q75, 1);
  console.log(id, await sparse(q75, [{ output, percent: 20 }]));
}
