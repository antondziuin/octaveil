/*
Copyright 2026 Anton Dziuin
SPDX-License-Identifier: Apache-2.0
*/
import { models } from '../examples/gallery.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join } from 'node:path';

test('every example ships a preview, a GLB and a complete Sparse 20 bake', async () => {
  const root = 'site/public';
  const ids = await readdir(join(root, 'bakes'));
  assert.deepEqual(ids.sort(), Object.keys(models).sort());
  for (const id of ids) {
    assert.ok((await stat(join(root, id + '.webp'))).size > 0);
    const glb = await readFile(join(root, 'models', id + '.glb'));
    assert.equal(glb.toString('ascii', 0, 4), 'glTF');
    assert.equal(glb.readUInt32LE(8), glb.length);
    const dir = join(root, 'bakes', id);
    const manifest = JSON.parse(await readFile(join(dir, 'manifest.json'), 'utf8'));
    for (const { color, depth } of [manifest, manifest.back]) {
      for (const path of [color, depth]) {
        const file = await readFile(join(dir, path));
        const hash = createHash('sha256').update(file).digest('hex').slice(0, 16);
        assert.ok(path.includes(hash), id + '/' + path);
      }
    }
  }
});
