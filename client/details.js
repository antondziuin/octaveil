/*
Copyright 2026 Anton Dziuin
SPDX-License-Identifier: Apache-2.0
*/
import { cellBasis, cellDirection } from './projection.js';

// Collect only front-layer samples on ridges one or two texels wide.
// Search along both axes to catch diagonal struts. Opposite sides must
// recede by about the same depth step rejected by the projection shader.
// Using every cell makes the sample set stable as the view triangle changes.
const STRIDE = 5;
const LIMIT = 200000; // At most 2 MB on the GPU. Never truncate to the first few views.
export function collectDetails(depth, grid, side) {
  const width = grid * side;
  let points = new Int16Array(STRIDE * 4096),
    n = 0;
  for (let j = 0; j < grid; ++j)
    for (let i = 0; i < grid; ++i) {
      const { right, up, fwd } = cellBasis(cellDirection(i, j, 'full', grid));
      // No test may cross a cell boundary into an unrelated camera.
      for (let y = 2; y < side - 2; ++y) {
        const row = (j * side + y) * width + i * side;
        for (let x = 2; x < side - 2; ++x) {
          const p = row + x,
            q = depth[p];
          if (!q) continue;
          const threshold = q - 2400;
          const horizontal =
            depth[p - 2] < threshold &&
            depth[p + 2] < threshold &&
            (depth[p - 1] < threshold || depth[p + 1] < threshold);
          if (
            !horizontal &&
            !(
              depth[p - 2 * width] < threshold &&
              depth[p + 2 * width] < threshold &&
              (depth[p - width] < threshold || depth[p + width] < threshold)
            )
          )
            continue;
          if (n === points.length) {
            if (n === LIMIT * STRIDE) return null;
            const more = new Int16Array(Math.min(n * 2, LIMIT * STRIDE));
            more.set(points);
            points = more;
          }
          const u = (((x + 0.5) * 2) / side - 1) * 32767,
            v = (((y + 0.5) * 2) / side - 1) * 32767;
          for (let axis = 0; axis < 3; axis++) {
            const value = right[axis] * u + up[axis] * v + fwd[axis] * (q - 32768);
            points[n++] = Math.round(Math.min(32767, Math.max(-32767, value)));
          }
          // XYZ in signed normalized shorts. The sign of the row encodes
          // a one-texel ridge, leaving the original color atlas untouched.
          const narrow =
            (depth[p - 1] < threshold && depth[p + 1] < threshold) ||
            (depth[p - width] < threshold && depth[p + width] < threshold);
          points[n++] = i * side + x;
          points[n++] = narrow ? -1 - j * side - y : j * side + y;
        }
      }
    }
  return points.subarray(0, n);
}

export function detailLayer(g, compile, depth, grid, side) {
  const data = collectDetails(depth, grid, side);
  if (!data?.length) return null;
  const { p, u } = compile(
    g,
    `#version 300 es
layout(location=0) in vec3 pos;
layout(location=1) in vec2 texel;
uniform mat3 camera;
uniform vec2 frame;
uniform float size;
flat out vec2 st;
flat out float alpha;
void main(){
 vec3 view=transpose(camera)*pos;
 // Prefer the regular surface wherever both reconstructions coincide.
 gl_Position=vec4(view.xy/frame,-view.z+0.01,1.);
 bool narrow=texel.y<0.;
 gl_PointSize=clamp(size*(narrow?0.7:1.),1.,8.);
 alpha=narrow?clamp(size*0.43,0.28,0.8):0.77;
 st=vec2(texel.x,narrow?-1.-texel.y:texel.y);
}`,
    `#version 300 es
precision highp float;
uniform highp sampler2D atlas;
flat in vec2 st;
flat in float alpha;
out vec4 pixel;
void main(){
 pixel=vec4(texelFetch(atlas,ivec2(st),0).rgb,alpha);
}`,
  );
  const vao = g.createVertexArray(),
    buffer = g.createBuffer();
  g.bindVertexArray(vao);
  g.bindBuffer(g.ARRAY_BUFFER, buffer);
  g.bufferData(g.ARRAY_BUFFER, data, g.STATIC_DRAW);
  g.enableVertexAttribArray(0);
  g.vertexAttribPointer(0, 3, g.SHORT, true, STRIDE * 2, 0);
  g.enableVertexAttribArray(1);
  g.vertexAttribPointer(1, 2, g.SHORT, false, STRIDE * 2, 6);
  g.bindBuffer(g.ARRAY_BUFFER, null);
  g.bindVertexArray(null);
  const count = data.length / STRIDE;
  return {
    stats: { count, bytes: data.byteLength },
    draw(camera, frame, size) {
      g.useProgram(p);
      g.bindVertexArray(vao);
      g.uniformMatrix3fv(u.camera, false, camera);
      g.uniform2fv(u.frame, frame);
      g.uniform1f(u.size, size);
      g.uniform1i(u.atlas, 0);
      g.drawArrays(g.POINTS, 0, count);
    },
    dispose() {
      g.deleteBuffer(buffer);
      g.deleteVertexArray(vao);
      g.deleteProgram(p);
    },
  };
}
