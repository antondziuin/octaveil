/*
Copyright 2026 Anton Dziuin
SPDX-License-Identifier: Apache-2.0
*/
// A missing entry looks up the shared zero page. No requantization.
const tile = 8;
export function planPages(depth, width, scale, withColor = true) {
  if (
    !Number.isInteger(width) ||
    width < 1 ||
    width > 4096 ||
    depth.length !== width * width ||
    ![1, 2, 4].includes(scale) ||
    width % scale
  )
    throw Error('Invalid atlas dimensions');
  const n = Math.ceil(width / tile);
  const ids = new Uint16Array(n * n);
  let count = 1;
  for (let y = 0; y < width; y++) {
    let row = (y >> 3) * n;
    for (let x = 0, i = y * width; x < width; x++, i++) {
      if (!depth[i]) continue;
      const page = row + (x >> 3);
      if (!ids[page]) {
        if (count >= 65536) return null;
        ids[page] = count++;
      }
    }
  }
  const cols = Math.min(256, 2 ** Math.ceil(Math.log2(Math.sqrt(count))));
  const rows = Math.ceil(count / cols);
  const depthBytes = cols * rows * 128 + ids.byteLength;
  if (depthBytes >= depth.byteLength) return null;
  const stride = tile / scale + 2;
  const colorBytes = cols * rows * stride * stride * 4;
  const denseColor = 4 * (width / scale) ** 2;
  const packColor = withColor && colorBytes < denseColor;
  return {
    ids,
    n,
    count,
    cols,
    rows,
    scale,
    stride,
    packColor,
    width,
    depthBytes,
    colorBytes: packColor ? colorBytes : denseColor,
  };
}
export function packPages(plan, depth, rgba) {
  const { width, ids, n, cols, rows, scale, stride, packColor } = plan;
  const z = new Uint16Array(cols * rows * 64);
  const colors = packColor ? new Uint32Array(cols * rows * stride * stride) : null;
  const w = width / scale;
  if (packColor && rgba?.length !== w * w) throw Error('Invalid sparse colors');
  for (let k = 0; k < ids.length; k++) {
    const id = ids[k];
    if (!id) continue;
    const x = (k % n) * 8,
      y = Math.floor(k / n) * 8;
    const px = id % cols,
      py = Math.floor(id / cols);
    for (let j = 0; j < 8 && y + j < width; j++) {
      const src = (y + j) * width + x,
        dst = ((py * 8 + j) * cols + px) * 8;
      for (let u = 0; u < 8 && x + u < width; u++) z[dst + u] = depth[src + u];
    }
    if (!packColor) continue;
    // One texel of the original image on all four sides, including corners.
    for (let j = 0; j < stride; j++) {
      const sy = Math.max(0, Math.min(w - 1, y / scale + j - 1));
      const dst = ((py * stride + j) * cols + px) * stride;
      for (let u = 0; u < stride; u++) {
        const sx = Math.max(0, Math.min(w - 1, x / scale + u - 1));
        colors[dst + u] = rgba[sy * w + sx];
      }
    }
  }
  return { z, colors: colors && new Uint8Array(colors.buffer) };
}
export function atlasPixels(image) {
  const n = image.width;
  const canvas =
    typeof OffscreenCanvas === 'function'
      ? new OffscreenCanvas(n, n)
      : document.createElement('canvas');
  canvas.width = n;
  canvas.height = n;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(image, 0, 0);
  const pixels = ctx.getImageData(0, 0, n, n).data;
  canvas.width = canvas.height = 1;
  return new Uint32Array(pixels.buffer, pixels.byteOffset, n * n);
}
