/*
Copyright 2026 Anton Dziuin
SPDX-License-Identifier: Apache-2.0
*/
import { chromium } from 'playwright-core';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';

export async function visibility({ front, back, grid, side, samples = 7, size = 384 }) {
  if (
    !Number.isInteger(samples) ||
    samples < 1 ||
    samples > 32 ||
    !Number.isInteger(size) ||
    size < 64 ||
    size > 1024
  )
    throw Error('Unsupported visibility sampling settings');
  const js = await build({
    entryPoints: [fileURLToPath(new URL('./trace.js', import.meta.url))],
    bundle: true,
    format: 'iife',
    write: false,
  });
  const executablePath = process.env.CHROME_PATH;
  const browser = await chromium.launch({
    channel: executablePath ? undefined : 'chrome',
    executablePath,
    chromiumSandbox: true,
    headless: true,
    args: ['--enable-unsafe-swiftshader'],
  });
  try {
    const page = await browser.newPage({ serviceWorkers: 'block' });
    const chunks = [],
      errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text().slice(0, 1024));
    });
    await page.route('**/*', async (route) => {
      const req = route.request(),
        url = new URL(req.url());
      if (url.origin !== 'http://localhost') return route.abort();
      const path = url.pathname;
      if (path === '/')
        return route.fulfill({
          contentType: 'text/html',
          body: '<script src="/trace.js"></script>',
        });
      if (path === '/trace.js')
        return route.fulfill({
          contentType: 'text/javascript',
          body: Buffer.from(js.outputFiles[0].contents),
        });
      if (path === '/front' || path === '/back')
        return route.fulfill({ body: path === '/front' ? front : back });
      if (path === '/result' && req.method() === 'POST') {
        chunks.push(req.postDataBuffer());
        return route.fulfill({ status: 204 });
      }
      return route.abort();
    });
    await page.goto('http://localhost/');
    await page.evaluate((params) => window.trace(params), { grid, side, samples, size });
    if (errors.length) throw Error(errors.join('\n'));
    const limit = 2 * (grid * side) ** 2;
    const counts = gunzipSync(Buffer.concat(chunks), { maxOutputLength: limit });
    if (counts.length !== limit) throw Error('Incomplete votes');
    return counts;
  } finally {
    await browser.close();
  }
}
