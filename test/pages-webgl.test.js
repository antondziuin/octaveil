/*
Copyright 2026 Anton Dziuin
SPDX-License-Identifier: Apache-2.0
*/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import sharp from 'sharp';
import { packSparse } from '../server/sparse.js';

test(
  'WebGL sparse pages draw the same second layer with an odd page table',
  {
    skip: !process.env.OCTAVEIL_INTEGRATION,
  },
  async (t) => {
    const executablePath = process.env.CHROME_PATH;
    const browser = await chromium.launch({
      executablePath,
      channel: executablePath ? undefined : 'chrome',
      chromiumSandbox: true,
      args: ['--enable-unsafe-swiftshader'],
    });
    t.after(() => browser.close());
    const pg = await browser.newPage();
    const bundle = await build({
      entryPoints: ['client/index.js'],
      bundle: true,
      write: false,
      format: 'esm',
    });
    const grid = 3,
      side = 44,
      w = grid * side;
    const z = new Uint16Array(w * w);
    for (let y = 0; y < w; y++)
      for (let x = 0; x < w; x++) {
        if (Math.abs((x % side) - 22) < 9 && Math.abs((y % side) - 22) < 9) z[y * w + x] = 32768;
      }
    const color = 'color-0123456789abcdef.webp',
      depth = 'depth-0123456789abcdef.ovz';
    const back = {
      side,
      color,
      depth: 'depth-fedcba9876543210.ovz',
      sparse: { scale: 1, step: 16 },
    };
    // Empty front, so a missing back pass cannot satisfy the comparison.
    const files = new Map([
      ['/', '<canvas width="173" height="149"></canvas>'],
      ['/player.js', bundle.outputFiles[0].text],
      ['/manifest.json', JSON.stringify({ format: 'octaveil/1', grid, side, color, depth, back })],
      [
        '/' + color,
        await sharp({ create: { width: w, height: w, channels: 3, background: '#17ecc2' } })
          .webp({ lossless: true })
          .toBuffer(),
      ],
      ['/' + depth, gzipSync(Buffer.alloc(w * w * 2))],
      ['/' + back.depth, packSparse(z, w, side, 16)],
    ]);
    await pg.route('**/*', (route) => {
      const path = new URL(route.request().url()).pathname;
      if (!files.has(path)) return route.abort();
      const contentType =
        path === '/'
          ? 'text/html'
          : path.endsWith('.js')
            ? 'text/javascript'
            : path.endsWith('.webp')
              ? 'image/webp'
              : 'application/octet-stream';
      return route.fulfill({ body: files.get(path), contentType });
    });
    await pg.goto('https://example.test/');
    const ok = await pg.evaluate(async () => {
      const { createViewer } = await import('/player.js');
      const c = document.querySelector('canvas');
      for (const layerMode of ['fill', 'merge']) {
        let ref;
        for (const gpuStorage of ['dense', undefined, 'pages']) {
          const v = await createViewer(c, '/manifest.json', {
            gpuStorage,
            layerMode,
            attribution: false,
          });
          if (v.gpuBack.storage !== (gpuStorage ?? 'depth')) throw Error('unexpected fallback');
          const gl = c.getContext('webgl2');
          for (const yaw of [0, 0.23]) {
            v.draw({ yaw, pitch: 0.04 });
            const buf = new Uint8Array(c.width * c.height * 4);
            gl.readPixels(0, 0, c.width, c.height, gl.RGBA, gl.UNSIGNED_BYTE, buf);
            if (gl.getError() || !buf.some((x) => x)) throw Error('invalid sparse frame');
            if (gpuStorage === 'dense') (ref ??= new Map()).set(yaw, buf);
            else if (!buf.every((x, i) => ref.get(yaw)[i] === x)) throw Error('pixel mismatch');
          }
          v.dispose();
        }
      }
      return true;
    });
    assert.equal(ok, true);
  },
);
