/*
Copyright 2026 Anton Dziuin
SPDX-License-Identifier: Apache-2.0
*/
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { gunzipSync } from 'node:zlib';
import { bake } from '../server/bake.js';
import { reduceBack, repack } from '../server/repack.js';
import { unpackDepth, validate } from '../client/index.js';

test('Reject incompatible or external secondary atlases before fetching', async () => {
  const m = JSON.parse(await readFile('site/public/bakes/watch/manifest.json'));
  const back = { color: m.color, depth: m.depth };
  assert.equal(validate({ ...m, back }), m.grid * m.side);
  for (const props of [
    { side: 0 },
    { side: 12.3 },
    { side: m.side + 1 },
    { depth: '../' + back.depth },
    { color: 'https://example.org/' + back.color },
  ])
    assert.throws(() => validate({ ...m, back: { ...back, ...props } }));
  await assert.rejects(bake('missing', 'output', { layers: 3 }), /1 or 2/);
});

test('Downsample only coherent depths and keep unobserved pixels empty', () => {
  const rgba = Buffer.from([240, 0, 0, 255, 220, 0, 0, 255, 0, 200, 0, 255, 0, 0, 0, 0]);
  const front = new Uint16Array([1010, 1100, 2100, 0]);
  const z = new Uint16Array([1000, 1020, 100, 0]);
  const { color, raw, count } = reduceBack(rgba, z, front, 2, 2);
  assert.equal(count, 1);
  assert.equal(raw.readUInt16LE(0), 1008);
  assert.deepEqual([...color], [230, 0, 0, 255]);
  z[1] = 0;
  assert.equal(reduceBack(rgba, z, front, 2, 2).count, 0);
  assert.equal(reduceBack(rgba, z, front, 2, 1).raw.readUInt16LE(12), 0);
});

test(
  'Peel a second plane without changing the primary files',
  { skip: !process.env.OCTAVEIL_INTEGRATION },
  async (t) => {
    const tmp = await mkdtemp(join(tmpdir(), 'octaveil-ldi-'));
    t.after(() => rm(tmp, { recursive: true, force: true }));
    const source = join(tmp, 'planes.obj');
    await writeFile(
      source,
      [-0.2, 0.2]
        .map((z, k) => {
          const i = k * 4 + 1;
          return [
            `v -1 -1 ${z}`,
            `v 1 -1 ${z}`,
            `v 1 1 ${z}`,
            `v -1 1 ${z}`,
            `f ${i} ${i + 1} ${i + 2} ${i + 3}`,
          ].join('\n');
        })
        .join('\n') + '\n',
    );
    const dir = join(tmp, 'double'),
      opts = { grid: 5, side: 64 };
    const a = await bake(source, join(tmp, 'single'), opts);
    const b = await bake(source, dir, { ...opts, layers: 2 });
    assert.equal(a.color, b.color);
    assert.equal(a.depth, b.depth);
    assert.equal(a.bytes + b.back.bytes, b.bytes);
    const width = validate(b);
    const decode = async (name) => unpackDepth(gunzipSync(await readFile(join(dir, name))), width);
    const front = await decode(b.depth),
      hidden = await decode(b.back.depth);
    let behind = 0;
    for (let i = 0; i < hidden.length; i++)
      if (hidden[i]) {
        assert.ok(front[i] > hidden[i]);
        behind++;
      }
    assert.ok(behind > 100);
    const c = await repack(dir, join(tmp, 'compact'));
    assert.equal(c.back.side, 32);
    assert.equal(c.depth, a.depth);
    assert.equal(c.color, a.color);
    validate(c);
  },
);
