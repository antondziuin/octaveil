/*
Copyright 2026 Anton Dziuin
SPDX-License-Identifier: Apache-2.0
*/
// A bit per vertex, followed by planar low/high streams of residuals for
// the active vertices only. All coordinates are at full tile resolution.
export function predict(z, i, w, side) {
  const x = i % side,
    y = Math.floor(i / w) % side;
  const l = x ? z[i - 1] : 0,
    u = y ? z[i - w] : 0;
  if (!l || !u) return l || u;
  const diag = z[i - w - 1];
  if (!diag) return l;
  return Math.min(Math.max(l, u), Math.max(Math.min(l, u), l + u - diag));
}
export function unpackSparse(data, width, side, step) {
  const n = width * width,
    start = Math.ceil(n / 8),
    count = (data.length - start) / 2;
  if (!Number.isInteger(count) || count < 0 || count > n || ![16, 32, 64, 128].includes(step))
    throw Error('Invalid sparse field');
  const z = new Uint16Array(n);
  let k = 0;
  for (let i = 0; i < n; i++) {
    if ((data[i >> 3] & (1 << (i & 7))) === 0) continue;
    if (k >= count) throw Error('Missing sparse samples');
    const v = data[start + k] + 256 * data[start + count + k];
    k++;
    const q = predict(z, i, width, side) + step * ((v >>> 1) ^ -(v & 1));
    if (q < 1 || q > 65535) throw Error('Invalid sparse depth');
    z[i] = q;
  }
  if (k !== count) throw Error('Unexpected sparse samples');
  return z;
}
