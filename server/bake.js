/*
Copyright 2026 Anton Dziuin
SPDX-License-Identifier: Apache-2.0
*/
import { chromium } from 'playwright-core';
import { build } from 'esbuild';
import sharp from 'sharp';
import { gzipSync } from 'node:zlib';
import { readFile, writeFile, realpath, mkdtemp, rm, mkdir, rename, stat } from 'node:fs/promises';
import { dirname, basename, extname, join, resolve, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';

const here = dirname(fileURLToPath(import.meta.url));
const libs = resolve(dirname(fileURLToPath(import.meta.resolve('three'))), '../examples/jsm/libs');
const cad = {
  step: 'ReadStepFile',
  stp: 'ReadStepFile',
  igs: 'ReadIgesFile',
  iges: 'ReadIgesFile',
  brep: 'ReadBrepFile',
};
export const formats =
  'glb gltf obj stl ply fbx dae 3ds 3mf amf vrml wrl vtk vtp usd usda usdc usdz step stp iges igs brep blend abc'.split(
    ' ',
  );
const hash = (b) => createHash('sha256').update(b).digest('hex').slice(0, 16);
let bundle;
export async function within(root, path) {
  const base = await realpath(root),
    file = await realpath(resolve(base, path));
  if (!file.startsWith(base + sep)) throw Error('Path is outside model folder');
  return file;
}
async function convert(input, ext, temp) {
  if (['blend', 'abc', 'usd', 'usda', 'usdc', 'usdz'].includes(ext)) {
    const blender =
      process.env.BLENDER ||
      (process.platform === 'win32'
        ? 'C:/Program Files/Blender Foundation/Blender 5.1/blender.exe'
        : 'blender');
    const target = join(temp, 'converted.glb');
    await promisify(execFile)(
      blender,
      [
        '--background',
        '--factory-startup',
        '--disable-autoexec',
        '--python-exit-code',
        '1',
        '--python',
        join(here, 'blender.py'),
        '--',
        input,
        target,
      ],
      { timeout: 180000, windowsHide: true },
    );
    return { file: target, ext: 'glb' };
  }
  if (Object.hasOwn(cad, ext)) {
    const occt = await (await import('occt-import-js')).default();
    const result = occt[cad[ext]](await readFile(input), null);
    if (!result.success || !result.meshes.length) throw Error('CAD tessellation failed');
    const file = join(temp, 'converted.cad');
    await writeFile(file, JSON.stringify(result.meshes));
    return { file, ext: 'cad' };
  }
  return { file: input, ext };
}
async function render(file, ext, grid, side, layers) {
  const root = dirname(file),
    size = grid * side,
    length = size * size * 4;
  const buffers = Array.from({ length: layers * 2 }, () => Buffer.alloc(length)),
    offset = buffers.map(() => 0);
  bundle ??= build({
    entryPoints: [join(here, 'capture.js')],
    bundle: true,
    format: 'iife',
    write: false,
  });
  const js = (await bundle).outputFiles[0].contents;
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
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text().slice(0, 1500));
    });
    // Virtual origin only. No file:// access, public listener or remote assets.
    await page.route('**/*', async (route) => {
      const req = route.request(),
        url = new URL(req.url());
      if (url.origin !== 'http://localhost') return route.abort();
      try {
        const key = decodeURIComponent(url.pathname);
        if (key === '/')
          return await route.fulfill({
            contentType: 'text/html',
            body: '<script src="/capture.js"></script>',
          });
        if (key === '/capture.js')
          return await route.fulfill({ contentType: 'text/javascript', body: Buffer.from(js) });
        if (/^\/transfer\/[0-3]$/.test(key) && req.method() === 'POST') {
          const chunk = req.postDataBuffer(),
            k = Number(key.at(-1));
          if (k >= buffers.length || chunk.length + offset[k] > length)
            throw Error('Unexpected readback length');
          chunk.copy(buffers[k], offset[k]);
          offset[k] += chunk.length;
          return await route.fulfill({ status: 204 });
        }
        if (key.startsWith('/model/'))
          return await route.fulfill({ path: await within(root, key.slice(7)) });
        if (key.startsWith('/libs/'))
          return await route.fulfill({ path: await within(libs, key.slice(6)) });
      } catch (e) {
        errors.push(e.message);
      }
      await route.fulfill({ status: 404 });
    });
    await page.goto('http://localhost/');
    let timer;
    const info = await Promise.race([
      page.evaluate((params) => window.capture(params), {
        url: '/model/' + encodeURIComponent(basename(file)),
        ext,
        grid,
        side,
        layers,
      }),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(Error('Capture timed out')), 240000);
      }),
    ]).finally(() => clearTimeout(timer));
    if (errors.length) throw Error(errors.join('\n'));
    if (offset.some((x) => x !== length)) throw Error('Incomplete render');
    return { ...info, buffers };
  } finally {
    await browser.close();
  }
}

export function packDepth(raw, width) {
  const n = width * width,
    bytes = Buffer.alloc(n * 2);
  let prev = 0,
    hits = 0;
  for (let i = 0; i < n; i++) {
    const q = raw.readUInt16LE(i * 4);
    if (i % width === 0) prev = 0;
    const d = (q - prev) & 65535;
    bytes[i] = d & 255;
    bytes[n + i] = d >> 8;
    prev = q;
    if (q) hits++;
  }
  if (!hits) throw Error('No visible depth samples');
  return gzipSync(bytes, { level: 6 });
}
export async function bake(
  input,
  output,
  { grid = 13, side = 288, quality = 94, layers = 1 } = {},
) {
  if (layers !== 1 && layers !== 2) throw Error('Use 1 or 2 depth layers');
  if (
    ![side, grid, quality].every(Number.isInteger) ||
    side < 32 ||
    side > 1024 ||
    grid < 3 ||
    grid > 33 ||
    grid * side > 4096 ||
    quality < 1 ||
    quality > 100
  )
    throw Error(
      'Use 3–33 views per axis, 32–1024 pixels per view, up to 4096 total per axis and quality 1–100',
    );
  const path = await realpath(input),
    type = extname(path).slice(1).toLowerCase();
  if (!formats.includes(type) || !(await stat(path)).isFile())
    throw Error('Unsupported model: ' + type);
  const tmp = await mkdtemp(join(tmpdir(), 'octaveil-'));
  try {
    const { file, ext } = await convert(path, type, tmp);
    const { buffers, triangles } = await render(file, ext, grid, side, layers);
    const width = grid * side;
    await mkdir(output, { recursive: true });
    async function encode(pixels, raw) {
      const depth = packDepth(raw, width);
      const color = await sharp(pixels, { raw: { width, height: width, channels: 4 } })
        .webp({ quality, alphaQuality: 100, effort: 4 })
        .toBuffer();
      const files = {
        color: 'color-' + hash(color) + '.webp',
        depth: 'depth-' + hash(depth) + '.ovz',
        bytes: color.length + depth.length,
      };
      for (const [key, bytes] of [
        ['depth', depth],
        ['color', color],
      ]) {
        const dest = join(output, files[key]);
        if (!existsSync(dest) || hash(await readFile(dest)) !== hash(bytes))
          await writeFile(dest, bytes);
      }
      return files;
    }
    const manifest = {
      format: 'octaveil/1',
      grid,
      side,
      triangles,
      ...(await encode(buffers[0], buffers[1])),
    };
    if (layers === 2 && buffers[3].some((b, i) => i % 4 < 2 && b !== 0)) {
      manifest.back = await encode(buffers[2], buffers[3]);
      manifest.bytes += manifest.back.bytes;
    }
    const pending = join(output, '.' + basename(tmp) + '.tmp');
    await writeFile(pending, JSON.stringify(manifest, null, 2) + '\n');
    await rename(pending, join(output, 'manifest.json'));
    return manifest;
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
}
