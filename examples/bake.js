/*
Copyright 2026 Anton Dziuin
SPDX-License-Identifier: Apache-2.0
*/
import { bake } from '../server/bake.js';
for (const [id, grid, side] of [
  ['island', 11, 372],
  ['rover', 13, 312],
  ['watch', 11, 372],
]) {
  console.log(
    id,
    await bake('site/public/models/' + id + '.glb', 'site/public/bakes/' + id, {
      grid,
      side,
      quality: 96,
    }),
  );
}
