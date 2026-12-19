/*
Copyright 2026 Anton Dziuin
SPDX-License-Identifier: Apache-2.0
*/
const LAYOUT_HEMI = 'hemi',
  LAYOUT_FULL = 'full',
  GRID_SIZE = 13;

function clamp01(x) {
  return !(x > 0) ? 0 : x > 1 ? 1 : x;
}

function signNotZero(v) {
  return v >= 0 ? 1 : -1;
}

/**
 * Normalise a 3-vector; returns `[0, 1, 0]` for degenerate input.
 * @param {number} x @param {number} y @param {number} z
 * @returns {[number, number, number]}
 */
export function normalize3(x, y, z) {
  const len = Math.hypot(x, y, z);
  if (!(len >= 1e-12)) return [0, 1, 0];
  const inv = 1 / len;
  return [x * inv, y * inv, z * inv];
}

function _warpOctY(x, y, z, expVal) {
  if (!(expVal > 0 && Math.abs(expVal - 1.0) > 1e-6)) return [x, y, z];
  const ay = Math.min(Math.abs(y), 1.0);
  const wy = (y < 0 ? -1 : 1) * Math.pow(ay, expVal);
  const rh = Math.hypot(x, z);
  if (rh > 1e-7) {
    const nr = Math.sqrt(Math.max(0, 1.0 - wy * wy)) / rh;
    return [x * nr, wy, z * nr];
  }
  return [0, y < 0 ? -1 : 1, 0];
}

/**
 * Encode a unit direction (centre -> camera) into octahedral UV in `[0, 1]^2`.
 *
 * - `hemi`: upper hemisphere (`y >= 0`) rotated 45 deg so the equatorial diamond
 *   fills the whole `[0, 1]^2` square.
 * - `full`: full sphere (`y in [-1, 1]`) with lower hemisphere folded across the
 *   diamond diagonals.
 * - `octExp`: optional latitude warp exponent (`< 1` densifies equator; `1` = linear).
 *
 * @param {number} dx @param {number} dy @param {number} dz
 * @param {'hemi'|'full'} [layout='hemi']
 * @param {number} [octExp=1.0]
 * @returns {[number, number]}
 */
export function encodeOctahedron(dx, dy, dz, layout = LAYOUT_FULL, octExp = 1.0) {
  if (layout === LAYOUT_HEMI) {
    const n0 = normalize3(dx, dy < 0 ? 0 : dy, dz);
    const [x, y, z] = _warpOctY(n0[0], n0[1], n0[2], octExp);
    const l1 = Math.abs(x) + Math.abs(y) + Math.abs(z);
    const px = x / l1;
    const pz = z / l1;
    const ox = px + pz;
    const oy = pz - px;
    return [clamp01(ox * 0.5 + 0.5), clamp01(oy * 0.5 + 0.5)];
  }
  const n0 = normalize3(dx, dy, dz);
  const [x, y, z] = _warpOctY(n0[0], n0[1], n0[2], octExp);
  const l1 = Math.abs(x) + Math.abs(y) + Math.abs(z);
  const px = x / l1;
  const py = y / l1;
  const pz = z / l1;
  let ox = px;
  let oy = pz;
  if (py < 0) {
    ox = (1 - Math.abs(pz)) * signNotZero(px);
    oy = (1 - Math.abs(px)) * signNotZero(pz);
  }
  return [clamp01(ox * 0.5 + 0.5), clamp01(oy * 0.5 + 0.5)];
}

/**
 * Decode octahedral UV in `[0, 1]^2` back into a unit direction (centre -> camera).
 * Exact inverse of `encodeOctahedron`.
 *
 * @param {number} u @param {number} v
 * @param {'hemi'|'full'} [layout='hemi']
 * @param {number} [octExp=1.0]
 * @returns {[number, number, number]}
 */
export function decodeOctahedron(u, v, layout = LAYOUT_FULL, octExp = 1.0) {
  const ox = clamp01(u) * 2 - 1;
  const oy = clamp01(v) * 2 - 1;
  let n;
  if (layout === LAYOUT_HEMI) {
    const px = (ox - oy) * 0.5;
    const pz = (ox + oy) * 0.5;
    const py = Math.max(0, 1 - Math.abs(px) - Math.abs(pz));
    n = normalize3(px, py, pz);
  } else {
    let px = ox;
    let pz = oy;
    const py = 1 - Math.abs(px) - Math.abs(pz);
    if (py < 0) {
      const nx = (1 - Math.abs(pz)) * signNotZero(px);
      const nz = (1 - Math.abs(px)) * signNotZero(pz);
      px = nx;
      pz = nz;
    }
    n = normalize3(px, py, pz);
  }
  return octExp > 0 && Math.abs(octExp - 1.0) > 1e-6
    ? _warpOctY(n[0], n[1], n[2], 1.0 / octExp)
    : n;
}

/**
 * Unit view direction (centre -> camera) for grid vertex `(ix, iy)`.
 * Boundary indices `0` and `gridSize - 1` lie exactly on the horizon / seam.
 *
 * @param {number} ix @param {number} iy
 * @param {'hemi'|'full'} [layout='hemi']
 * @param {number} [gridSize=GRID_SIZE]
 * @param {number} [octExp=1.0]
 * @returns {[number, number, number]}
 */
export function cellDirection(ix, iy, layout = LAYOUT_FULL, gridSize = GRID_SIZE, octExp = 1.0) {
  const denom = Math.max(1, gridSize - 1);
  return decodeOctahedron(ix / denom, iy / denom, layout, octExp);
}

/**
 * Deterministic right-handed orthonormal camera basis for a view direction `fwd`
 * (pointing from sphere centre toward the camera).
 *
 * Matches Three.js `camera.up.set(...refUp); camera.lookAt(center)`:
 *   right = normalize(cross(refUp, fwd))
 *   up    = cross(fwd, right)
 *   right x up = fwd
 *
 * Columns map orthographic coordinates to the world frame.
 *
 * @param {readonly [number, number, number]} fwdIn
 * @returns {{ right: [number, number, number], up: [number, number, number], fwd: [number, number, number], refUp: [number, number, number] }}
 */
export function cellBasis(fwdIn) {
  const fwd = normalize3(fwdIn[0], fwdIn[1], fwdIn[2]);
  // Pole guard: when looking straight down or straight up, switch reference up
  // to -Z so cross(refUp, fwd) stays unit-length without NaN.
  const refUp = Math.abs(fwd[1]) > 0.999 ? [0, 0, -1] : [0, 1, 0];
  // right = normalize(cross(refUp, fwd))
  const rx = refUp[1] * fwd[2] - refUp[2] * fwd[1];
  const ry = refUp[2] * fwd[0] - refUp[0] * fwd[2];
  const rz = refUp[0] * fwd[1] - refUp[1] * fwd[0];
  const right = normalize3(rx, ry, rz);
  // up = cross(fwd, right)
  const ux = fwd[1] * right[2] - fwd[2] * right[1];
  const uy = fwd[2] * right[0] - fwd[0] * right[2];
  const uz = fwd[0] * right[1] - fwd[1] * right[0];
  const up = normalize3(ux, uy, uz);
  return { right, up, fwd, refUp };
}
// Only the two measured Full profiles use the 64 alternate diagonals.
export function useGuardedDiagonals(gridSize, layout, octExp) {
  return gridSize === 16 && layout === LAYOUT_FULL && (octExp === 0.76 || octExp === 0.8);
}

/**
 * Find the 3 lattice vertices and barycentric weights containing octahedral UV `(u, v)`.
 * On odd full-sphere grids, split cells on the equator along the fold.
 * Both splits interpolate the same two endpoints along each shared edge.
 *
 * @param {number} u @param {number} v
 * @param {number} [gridSize=GRID_SIZE]
 * @param {string} [layout=LAYOUT_FULL]
 * @param {number} [octExp=1]
 * @returns {{ cells: [[number, number], [number, number], [number, number]], weights: [number, number, number] }}
 */
export function barycentricTri(u, v, gridSize = GRID_SIZE, layout = LAYOUT_FULL, octExp = 1) {
  const maxCell = gridSize - 2;
  const gx = clamp01(u) * (gridSize - 1);
  const gy = clamp01(v) * (gridSize - 1);
  const ix = Math.min(Math.floor(gx), maxCell);
  const iy = Math.min(Math.floor(gy), maxCell);
  const fx = gx - ix;
  const fy = gy - iy;
  // Grid units relative to the octahedron center, measured at cell centers.
  // A fold cell in the ++ or -- quadrant needs the descending diagonal.
  // The other split can pick three cameras on one great circle near a side
  // view. None of those samples sees the surface coming into view.
  const radius = (gridSize - 1) / 2;
  const x = ix + 0.5 - radius,
    y = iy + 0.5 - radius;
  const distance = Math.abs(x) + Math.abs(y);
  const onFold = layout === LAYOUT_FULL && distance === radius;
  const guarded =
    useGuardedDiagonals(gridSize, layout, octExp) &&
    ((distance >= 3 && distance <= 6) || (distance >= 9 && distance <= 12));
  if (x * y > 0 && (onFold || guarded)) {
    const near = fx + fy <= 1;
    return {
      cells: [near ? [ix, iy] : [ix + 1, iy + 1], [ix + 1, iy], [ix, iy + 1]],
      weights: near ? [1 - fx - fy, fx, fy] : [fx + fy - 1, 1 - fy, 1 - fx],
    };
  }
  if (fx >= fy) {
    return {
      cells: [
        [ix, iy],
        [ix + 1, iy],
        [ix + 1, iy + 1],
      ],
      weights: [1 - fx, fx - fy, fy],
    };
  }
  return {
    cells: [
      [ix, iy],
      [ix, iy + 1],
      [ix + 1, iy + 1],
    ],
    weights: [1 - fy, fy - fx, fx],
  };
}
