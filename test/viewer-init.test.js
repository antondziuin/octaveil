/*
Copyright 2026 Anton Dziuin
SPDX-License-Identifier: Apache-2.0
*/
import test from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { compile, createViewer } from '../client/index.js';

// Model ownership, not GPU memory consumption. Every created object has an identity.
function context({ failShader = 0, failLink = 0, nullShader = 0, nullProgram = 0 } = {}) {
  const made = [],
    deleted = [];
  let shaders = 0,
    programs = 0;
  const create = (kind, index) => {
    const object = { kind, index };
    made.push(object);
    return object;
  };
  const g = {
    VERTEX_SHADER: 1,
    FRAGMENT_SHADER: 2,
    COMPILE_STATUS: 3,
    LINK_STATUS: 4,
    ACTIVE_UNIFORMS: 5,
    createProgram: () => (++programs === nullProgram ? null : create('program', programs)),
    createShader: () => (++shaders === nullShader ? null : create('shader', shaders)),
    shaderSource() {},
    compileShader() {},
    attachShader() {},
    linkProgram() {},
    getShaderParameter: (s) => s.index !== failShader,
    getProgramParameter: (p, key) => (key === 4 ? p.index !== failLink : 0),
    getShaderInfoLog: (s) => 'shader diagnostic ' + s.index,
    getProgramInfoLog: (p) => 'link diagnostic ' + p.index,
    deleteShader: (s) => deleted.push(s),
    deleteProgram: (p) => deleted.push(p),
    getContextAttributes: () => ({ depth: true }),
    getParameter: () => 4,
  };
  for (const kind of ['Texture', 'VertexArray', 'Buffer', 'Framebuffer']) {
    g['create' + kind] = () => create(kind);
    g['delete' + kind] = (object) => deleted.push(object);
  }
  // Rendering calls are inert; allocation and deletion calls above remain observable.
  const gl = new Proxy(g, {
    get: (obj, key) => (key in obj ? obj[key] : () => {}),
  });
  const closed = () => {
    for (const o of made) assert.equal(deleted.filter((x) => x === o).length, 1, o.kind);
    assert.equal(deleted.length, made.length);
  };
  return { gl, made, deleted, closed };
}
for (const [name, options, expected] of [
  ['vertex', { failShader: 1 }, /shader diagnostic 1/],
  ['fragment', { failShader: 2 }, /shader diagnostic 2/],
  ['link', { failLink: 1 }, /link diagnostic 1/],
  ['program allocation', { nullProgram: 1 }, /WebGL program creation failed/],
  ['second shader allocation', { nullShader: 2 }, /WebGL shader creation failed/],
]) {
  test('compile releases resources on ' + name + ' failure', () => {
    const c = context(options);
    assert.throws(() => compile(c.gl, 'vertex', 'fragment'), expected);
    c.closed();
  });
}
test('compile transfers only the successful linked program to the caller', () => {
  const c = context();
  const { p } = compile(c.gl, 'vertex', 'fragment');
  assert.equal(c.deleted.length, 2);
  assert.ok(c.deleted.every((x) => x.kind === 'shader'));
  c.gl.deleteProgram(p);
  c.closed();
});

function fixture(t, { back = false, gateLayer = 0, invalidLayer = 0, ...failure } = {}) {
  const c = context(failure),
    bitmaps = [],
    credits = [];
  const front = {
    color: 'color-0123456789abcdef.webp',
    depth: 'depth-0123456789abcdef.ovz',
  };
  const secondary = {
    color: 'color-fedcba9876543210.webp',
    depth: 'depth-fedcba9876543210.ovz',
    side: 32,
  };
  const meta = {
    format: 'octaveil/1',
    grid: 3,
    side: 32,
    ...front,
    ...(back ? { back: secondary } : {}),
  };
  const zip = gzipSync(Buffer.alloc(96 * 96 * 2));
  let release, entered;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const started = new Promise((resolve) => {
    entered = resolve;
  });
  t.mock.method(globalThis, 'fetch', async (url) => {
    if (url.pathname.endsWith('manifest.json')) return Response.json(meta);
    if (url.pathname.endsWith('.webp')) return new Response('color');
    if (url.pathname.endsWith('.ovz')) return new Response(zip);
    throw Error('unexpected fixture URL ' + url);
  });
  const descriptors = new Map();
  function install(name, value) {
    descriptors.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, {
      value,
      configurable: true,
      writable: true,
    });
  }
  install('document', {
    baseURI: 'https://fixture.test/',
    createElement: () => ({ style: {} }),
  });
  install('createImageBitmap', async () => {
    const image = {
      width: 96,
      height: 96,
      closes: 0,
      close() {
        this.closes++;
      },
    };
    bitmaps.push(image);
    if (bitmaps.length === invalidLayer) image.width--;
    if (bitmaps.length === gateLayer) {
      entered();
      await gate;
    }
    return image;
  });
  t.after(() => {
    for (const [name, descriptor] of descriptors) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
  });
  const canvas = {
    width: 128,
    height: 128,
    getContext: () => c.gl,
    after: (credit) => credits.push(credit),
  };
  return {
    ...c,
    bitmaps,
    credits,
    release,
    started,
    create: (opts = {}) => createViewer(canvas, '/manifest.json', opts),
  };
}
for (const back of [false, true]) {
  for (const [name, failure, expected] of [
    ['projection', { failShader: 1 }, /shader diagnostic 1/],
    ['blend', { failShader: 4 }, /shader diagnostic 4/],
    ['blend link', { failLink: 2 }, /link diagnostic 2/],
  ]) {
    test(`viewer releases decoded layers and owned programs on ${name} failure (back=${back})`, async (t) => {
      const f = fixture(t, { back, ...failure });
      await assert.rejects(f.create(), expected);
      assert.equal(f.bitmaps.length, back ? 2 : 1);
      assert.ok(f.bitmaps.every((image) => image.closes === 1));
      assert.equal(f.credits.length, 0);
      assert.ok(f.made.every((x) => x.kind === 'program' || x.kind === 'shader'));
      f.closed();
    });
  }
}
for (const [back, gateLayer] of [
  [false, 1],
  [true, 1],
  [true, 2],
]) {
  test(`late decode abort releases bitmaps without initializing graphics (back=${back}, layer=${gateLayer})`, async (t) => {
    const f = fixture(t, { back, gateLayer });
    const controller = new AbortController();
    const reason = Error('obsolete selection');
    const pending = f.create({ signal: controller.signal });
    await f.started;
    controller.abort(reason);
    f.release();
    await assert.rejects(pending, (error) => error === reason);
    assert.equal(f.bitmaps.length, gateLayer);
    assert.ok(f.bitmaps.every((image) => image.closes === 1));
    assert.equal(f.made.length, 0);
    assert.equal(f.credits.length, 0);
  });
}
test('invalid back dimensions still close both layers exactly once', async (t) => {
  const f = fixture(t, { back: true, invalidLayer: 2 });
  await assert.rejects(f.create(), /Atlas dimensions do not match/);
  assert.equal(f.bitmaps.length, 2);
  assert.ok(f.bitmaps.every((image) => image.closes === 1));
  assert.equal(f.made.length, 0);
});
for (const back of [false, true]) {
  test(`successful viewer still owns and disposes graphics (back=${back})`, async (t) => {
    const f = fixture(t, { back });
    const opts = back
      ? { signal: new AbortController().signal, attribution: false }
      : { attribution: false };
    const viewer = await f.create(opts);
    assert.equal(f.bitmaps.length, back ? 2 : 1);
    assert.ok(f.bitmaps.every((image) => image.closes === 1));
    assert.equal(f.made.filter((x) => x.kind === 'program').length, 2);
    assert.equal(f.made.filter((x) => x.kind === 'Texture').length, back ? 4 : 2);
    viewer.dispose();
    f.closed();
  });
}
