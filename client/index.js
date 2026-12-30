/*
Copyright 2026 Anton Dziuin
SPDX-License-Identifier: Apache-2.0
*/
import { detailLayer } from './details.js';
import { atlasPixels, planPages, packPages } from './pages.js';
import { unpackSparse } from './sparse.js';
import { orbit, frameSize, columns } from './pose.js';
import { cellBasis, cellDirection, encodeOctahedron, barycentricTri } from './projection.js';
import { projectVS, projectFS, fullVS, blendFS } from './shaders.js';

export function validate(m) {
  const sparse = m.back?.sparse;
  if (
    sparse !== undefined &&
    (!sparse ||
      ![16, 32, 64, 128].includes(sparse.step) ||
      ![1, 2, 4].includes(sparse.scale) ||
      m.back.side !== m.side ||
      m.side % sparse.scale !== 0)
  )
    throw Error('Invalid sparse layer');
  const checkFiles = (part) =>
    typeof part?.color === 'string' &&
    typeof part?.depth === 'string' &&
    /^color-[0-9a-f]{16}\.webp$/.test(part.color) &&
    /^depth-[0-9a-f]{16}\.ovz$/.test(part.depth);
  if (
    m.format !== 'octaveil/1' ||
    ![m.grid, m.side].every(Number.isInteger) ||
    m.grid < 3 ||
    m.grid > 33 ||
    m.side < 32 ||
    m.side > 1024 ||
    m.side * m.grid > 4096 ||
    !checkFiles(m) ||
    (m.back !== undefined &&
      (!checkFiles(m.back) ||
        !Number.isInteger(m.back.side ?? m.side) ||
        (m.back.side ?? m.side) < 16 ||
        (m.back.side ?? m.side) > m.side))
  )
    throw Error('Invalid Octaveil manifest');
  return m.grid * m.side;
}
export function unpackDepth(bytes, width) {
  const n = width * width;
  if (bytes.length !== 2 * n) throw Error('Truncated depth field');
  const result = new Uint16Array(n);
  for (let row = 0; row < n; row += width) {
    let q = 0;
    for (let i = row; i < row + width; i++) {
      q = (q + bytes[i] + (bytes[i + n] << 8)) & 65535;
      result[i] = q;
    }
  }
  return result;
}
export async function loadDepth(response, width, sparse, side) {
  const reader = response.body.pipeThrough(new DecompressionStream('gzip')).getReader();
  const data = new Uint8Array(width * width * 2 + (sparse ? Math.ceil((width * width) / 8) : 0));
  let offset = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (offset + value.length > data.length) {
      await reader.cancel();
      throw Error('Oversize depth field');
    }
    data.set(value, offset);
    offset += value.length;
  }
  if (sparse) return unpackSparse(data.subarray(0, offset), width, side, sparse.step);
  return unpackDepth(data.subarray(0, offset), width);
}
export function compile(g, vs, fs) {
  const p = g.createProgram();
  if (!p) throw Error('WebGL program creation failed');
  try {
    for (const [stage, code] of [
      [g.VERTEX_SHADER, vs],
      [g.FRAGMENT_SHADER, fs],
    ]) {
      const s = g.createShader(stage);
      if (!s) throw Error('WebGL shader creation failed');
      try {
        g.shaderSource(s, code);
        g.compileShader(s);
        if (!g.getShaderParameter(s, g.COMPILE_STATUS)) throw Error(g.getShaderInfoLog(s));
        g.attachShader(p, s);
      } finally {
        g.deleteShader(s);
      }
    }
    g.linkProgram(p);
    if (!g.getProgramParameter(p, g.LINK_STATUS)) throw Error(g.getProgramInfoLog(p));
    const u = {};
    for (let i = 0; i < g.getProgramParameter(p, g.ACTIVE_UNIFORMS); i++) {
      const name = g.getActiveUniform(p, i).name;
      u[name] = g.getUniformLocation(p, name);
    }
    return { p, u };
  } catch (error) {
    g.deleteProgram(p);
    throw error;
  }
}
export function lattice(side) {
  const ids = new Uint32Array((side - 1) ** 2 * 6);
  let k = 0;
  for (let y = 0; y < side - 1; y++)
    for (let x = 0; x < side - 1; x++) {
      const a = y * side + x;
      ids[k++] = a;
      ids[k++] = a + 1;
      ids[k++] = a + side;
      ids[k++] = a + side;
      ids[k++] = a + 1;
      ids[k++] = a + side + 1;
    }
  return ids;
}
// The player owns this canvas. Draw on demand or from your animation loop.
export async function createViewer(
  canvas,
  url,
  {
    signal,
    attribution,
    fillGaps = true,
    layerMode = 'fill',
    gpuStorage = 'depth',
    thinDetails = false,
  } = {},
) {
  const root = new URL(url, document.baseURI);
  async function get(path) {
    const r = await fetch(new URL(path, root), { signal });
    if (!r.ok) throw Error('Octaveil: HTTP ' + r.status);
    return r;
  }
  const meta = await (await get(root)).json();
  const width = validate(meta),
    { grid, side } = meta;
  if (!['dense', 'pages', 'depth'].includes(gpuStorage)) throw Error('Unknown GPU storage');
  if (!['front', 'fill', 'merge'].includes(layerMode)) throw Error('Unknown depth layer mode');
  async function readLayer(part, size) {
    const [blob, depth] = await Promise.all([
      get(part.color).then((r) => r.blob()),
      get(part.depth).then((r) => loadDepth(r, size, part.sparse, side)),
    ]);
    signal?.throwIfAborted();
    const image = await createImageBitmap(blob, {
      colorSpaceConversion: 'none',
      premultiplyAlpha: 'none',
    });
    try {
      // Decoding cannot be aborted, but a superseded viewer need not initialize.
      signal?.throwIfAborted();
      const colorSize = size / (part.sparse?.scale ?? 1);
      if (image.width !== colorSize || image.height !== colorSize)
        throw Error('Atlas dimensions do not match');
      return { image, depth };
    } catch (error) {
      image.close();
      throw error;
    }
  }
  const g = canvas.getContext('webgl2', {
    alpha: true,
    antialias: false,
    premultipliedAlpha: true,
  });
  if (!g) throw Error('WebGL 2 is required');
  // Reuse the canvas depth buffer for a fallback behind the blended layers.
  const fallback = fillGaps && g.getContextAttributes().depth;
  const useBack = meta.back && layerMode !== 'front' && (layerMode === 'merge' || fallback);
  const frontData = await readLayer(meta, width);
  const backSide = meta.back?.side ?? side;
  let backData, project, blend;
  try {
    signal?.throwIfAborted();
    if (useBack) backData = await readLayer(meta.back, backSide * grid);
    signal?.throwIfAborted();
    project = compile(g, projectVS, projectFS);
    blend = compile(g, fullVS, blendFS);
  } catch (error) {
    frontData.image.close();
    backData?.image.close();
    if (project) g.deleteProgram(project.p);
    throw error;
  }
  const flat = g.TEXTURE_2D,
    array = g.TEXTURE_2D_ARRAY;
  function texture(target, filter) {
    const tex = g.createTexture();
    g.bindTexture(target, tex);
    g.texParameteri(target, g.TEXTURE_MIN_FILTER, filter);
    g.texParameteri(target, g.TEXTURE_MAG_FILTER, filter);
    for (const axis of [g.TEXTURE_WRAP_S, g.TEXTURE_WRAP_T])
      g.texParameteri(target, axis, g.CLAMP_TO_EDGE);
    return tex;
  }
  // R16UI rows (including the page table) can contain an odd number of texels.
  function uploadDepth(w, h, values) {
    const z = texture(flat, g.NEAREST);
    g.texImage2D(flat, 0, g.R16UI, w, h, 0, g.RED_INTEGER, g.UNSIGNED_SHORT, values);
    return z;
  }
  function upload({ image, depth }, side) {
    const size = grid * side;
    const rgb = texture(flat, g.LINEAR);
    g.texImage2D(flat, 0, g.RGBA8, g.RGBA, g.UNSIGNED_BYTE, image);
    image.close();
    const z = uploadDepth(size, size, depth);
    return { rgb, z, side };
  }
  function uploadBack(data) {
    if (!meta.back.sparse || gpuStorage === 'dense') return upload(data, backSide);
    const { image, depth } = data;
    const { scale } = meta.back.sparse;
    let plan = planPages(depth, width, scale, gpuStorage === 'pages');
    if (!plan) return upload(data, backSide);
    const pixels = plan.packColor && atlasPixels(image);
    if (plan.packColor && !pixels)
      plan = { ...plan, packColor: false, colorBytes: 4 * image.width * image.height };
    const { z: packed, colors } = packPages(plan, depth, pixels);
    const { cols, rows, n, ids, stride, depthBytes, colorBytes } = plan;
    const rgb = texture(flat, g.LINEAR);
    if (colors)
      g.texImage2D(
        flat,
        0,
        g.RGBA8,
        cols * stride,
        rows * stride,
        0,
        g.RGBA,
        g.UNSIGNED_BYTE,
        colors,
      );
    else g.texImage2D(flat, 0, g.RGBA8, g.RGBA, g.UNSIGNED_BYTE, image);
    image.close();
    const z = uploadDepth(cols * 8, rows * 8, packed);
    const pages = uploadDepth(n, n, ids);
    const define = (code) =>
      code.replace(
        '#version 300 es',
        '#version 300 es\n#define PAGED' + (colors ? '\n#define PAGED_COLOR' : ''),
      );
    const program = compile(g, define(projectVS), define(projectFS));
    return {
      rgb,
      z,
      side: backSide,
      pages,
      cols,
      program,
      scale,
      stats: { count: plan.count, depthBytes, colorBytes, storage: colors ? 'pages' : 'depth' },
    };
  }
  const alignment = g.getParameter(g.UNPACK_ALIGNMENT);
  let front, back;
  try {
    g.pixelStorei(g.UNPACK_ALIGNMENT, 2);
    front = upload(frontData, side);
    back = backData && uploadBack(backData);
  } finally {
    g.pixelStorei(g.UNPACK_ALIGNMENT, alignment);
  }
  const details = thinDetails ? detailLayer(g, compile, frontData.depth, grid, side) : null;
  const meshes = new Map();
  for (const layer of [front, back]) {
    if (!layer || meshes.has(layer.side)) continue;
    const vao = g.createVertexArray(),
      idx = g.createBuffer();
    g.bindVertexArray(vao);
    g.bindBuffer(g.ELEMENT_ARRAY_BUFFER, idx);
    const indices = lattice(layer.side);
    g.bufferData(g.ELEMENT_ARRAY_BUFFER, indices, g.STATIC_DRAW);
    meshes.set(layer.side, { vao, idx, count: indices.length });
  }
  const fbo = g.createFramebuffer();
  let layers,
    depths,
    w = 0,
    h = 0,
    dead = false;
  function resize() {
    if (w === canvas.width && h === canvas.height) return;
    w = canvas.width;
    h = canvas.height;
    if (layers) {
      g.deleteTexture(layers);
      g.deleteTexture(depths);
    }
    layers = texture(array, g.NEAREST);
    g.texStorage3D(array, 1, g.RGBA8, w, h, 3);
    depths = texture(array, g.NEAREST);
    g.texStorage3D(array, 1, g.DEPTH_COMPONENT24, w, h, 3);
  }
  function draw({ yaw = 0.45, pitch = 0.16, zoom = 1 } = {}) {
    if (dead || !canvas.width || !canvas.height || g.isContextLost()) return;
    resize();
    const cam = orbit(yaw, pitch);
    const { cells, weights } = barycentricTri(...encodeOctahedron(...cam.fwd), grid);
    g.viewport(0, 0, w, h);
    g.bindFramebuffer(g.FRAMEBUFFER, fbo);
    g.enable(g.DEPTH_TEST);
    let u;
    const camera = columns(cam),
      frame = frameSize(w / h, zoom);
    let current, mesh;
    function bind(layer) {
      if (layer === current) return;
      if (!current || layer.program !== current.program) {
        const program = layer.program || project;
        g.useProgram(program.p);
        u = program.u;
        g.uniform1i(u.uColor, 0);
        g.uniform1i(u.uDepth, 1);
        g.uniformMatrix3fv(u.uCamera, false, camera);
        g.uniform2fv(u.uFrame, frame);
        if (layer.pages) {
          g.activeTexture(g.TEXTURE2);
          g.bindTexture(flat, layer.pages);
          g.uniform1i(u.uPages, 2);
          g.uniform1i(u.uWidth, width);
          g.uniform1i(u.uCols, layer.cols);
          if (u.uScale) g.uniform1i(u.uScale, layer.scale);
        }
      }
      current = layer;
      mesh = meshes.get(layer.side);
      g.bindVertexArray(mesh.vao);
      g.activeTexture(g.TEXTURE0);
      g.bindTexture(flat, layer.rgb);
      g.activeTexture(g.TEXTURE1);
      g.bindTexture(flat, layer.z);
      g.uniform1i(u.uSide, layer.side);
    }
    g.clearColor(0, 0, 0, 0);
    function projectView(x, y) {
      g.uniform2i(u.uCell, x, y);
      g.uniformMatrix3fv(u.uSource, false, columns(cellBasis(cellDirection(x, y, 'full', grid))));
      g.drawElements(g.TRIANGLES, mesh.count, g.UNSIGNED_INT, 0);
    }
    for (let k = 0; k < 3; k++) {
      g.framebufferTextureLayer(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, layers, 0, k);
      g.framebufferTextureLayer(g.FRAMEBUFFER, g.DEPTH_ATTACHMENT, depths, 0, k);
      g.clear(g.COLOR_BUFFER_BIT | g.DEPTH_BUFFER_BIT);
      bind(front);
      projectView(...cells[k]);
      // One shared set of details in the first layer. The remaining layers
      // still participate in depth rejection, occlusion and color blending.
      if (k === 0 && details) {
        details.draw(camera, frame, (0.6 * Math.min(w, h) * zoom) / side);
        current = null;
      }
      if (back && layerMode === 'merge') {
        bind(back);
        projectView(...cells[k]);
      }
    }
    g.bindFramebuffer(g.FRAMEBUFFER, null);
    g.clear(g.COLOR_BUFFER_BIT | g.DEPTH_BUFFER_BIT);
    if (fallback) {
      // Each grid coordinate occurs twice among the four corners. XOR of
      // the chosen three gives the remaining corner for either diagonal.
      // blendFS overwrites this view everywhere except discarded pixels.
      const [a, b, c] = cells;
      const other = [a[0] ^ b[0] ^ c[0], a[1] ^ b[1] ^ c[1]];
      // In fill mode all front samples take precedence, including the
      // fourth view. Split the depth range only in the fallback buffer.
      const fill = back && layerMode === 'fill';
      if (fill) g.depthRange(0, 0.5);
      bind(front);
      projectView(...other);
      if (back) {
        if (fill) g.depthRange(0.5, 1);
        bind(back);
        projectView(...other);
        if (fill) {
          for (const cell of cells) projectView(...cell);
          g.depthRange(0, 1);
        }
      }
    }
    g.disable(g.DEPTH_TEST);
    g.useProgram(blend.p);
    g.activeTexture(g.TEXTURE0);
    g.bindTexture(array, layers);
    g.activeTexture(g.TEXTURE1);
    g.bindTexture(array, depths);
    g.uniform1i(blend.u.uLayers, 0);
    g.uniform1i(blend.u.uZ, 1);
    g.uniform3fv(blend.u.uWeights, weights);
    g.drawArrays(g.TRIANGLES, 0, 3);
  }
  function dispose() {
    if (credit && !attribution) credit.remove();
    dead = true;
    for (const t of [front.rgb, front.z, back?.rgb, back?.z, back?.pages, layers, depths])
      if (t) g.deleteTexture(t);
    for (const { idx, vao } of meshes.values()) {
      g.deleteBuffer(idx);
      g.deleteVertexArray(vao);
    }
    details?.dispose();
    g.deleteFramebuffer(fbo);
    if (back?.program) g.deleteProgram(back.program.p);
    g.deleteProgram(project.p);
    g.deleteProgram(blend.p);
  }
  // A dedicated host is useful for fullscreen containers and responsive embeds.
  const credit = attribution === false ? null : attribution || document.createElement('a');
  if (credit) {
    credit.href = 'https://octaveil.dziuin.dev/';
    credit.textContent = 'Octaveil · © 2026 Anton Dziuin';
    credit.target = '_blank';
    credit.rel = 'noopener';
    if (!attribution) {
      credit.style.cssText =
        'display:block;width:fit-content;padding:6px 10px;background:#fff;color:#3129aa;font:600 14px/1.4 system-ui;text-decoration:underline';
      canvas.after(credit);
    }
  }
  const gpuBack = !back
    ? null
    : (back.stats ?? {
        storage: 'dense',
        depthBytes: 2 * (grid * backSide) ** 2,
        colorBytes: 4 * ((grid * backSide) / (meta.back.sparse?.scale ?? 1)) ** 2,
      });
  return { draw, dispose, meta, gpuBack, detailStats: details?.stats ?? null };
}
