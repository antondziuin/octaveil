/*
Copyright 2026 Anton Dziuin
SPDX-License-Identifier: Apache-2.0
*/
import { compile, lattice, loadDepth } from '../client/index.js';
import { cellBasis, cellDirection, decodeOctahedron } from '../client/projection.js';
import { columns, orbit } from '../client/pose.js';
import { projectVS, projectFS } from '../client/shaders.js';

// Scatter a vote into the atlas for the winning back triangle. Red and
// green count the lower-left and upper-right triangles of each quad.
const scatterVS = `#version 300 es
precision highp float;
precision highp int;
uniform highp sampler2D ids;
uniform float width;
flat out vec2 vote;
void main(){
 int w=textureSize(ids,0).x;
 ivec4 data=ivec4(texelFetch(ids,ivec2(gl_VertexID%w,gl_VertexID/w),0)*255.+.5);
 gl_PointSize=1.;
 vote=vec2(0.);
 if (data.a==0) {gl_Position=vec4(2.,2.,0.,1.);return;}
 int n=data.r+(data.g<<8)+(data.b<<16);
 vec2 p=vec2(n&4095,n>>12);
 vote=(data.a<192?vec2(1.,0.):vec2(0.,1.))/255.;
 gl_Position=vec4((p+.5)*2./width-1.,0.,1.);
}`;
const scatterFS = `#version 300 es
precision highp float;
flat in vec2 vote;
out vec4 value;
void main(){value=vec4(vote,0.,1.);}
`;

window.trace = async ({ grid, side, samples, size }) => {
  const g = document.createElement('canvas').getContext('webgl2', { antialias: false });
  if (!g) throw Error('WebGL 2 required');
  const width = grid * side;
  const depth = async (path) => {
    const data = await loadDepth(await fetch(path), width);
    const t = g.createTexture();
    g.bindTexture(g.TEXTURE_2D, t);
    g.pixelStorei(g.UNPACK_ALIGNMENT, 1);
    g.texImage2D(g.TEXTURE_2D, 0, g.R16UI, width, width, 0, g.RED_INTEGER, g.UNSIGNED_SHORT, data);
    g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.NEAREST);
    g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MAG_FILTER, g.NEAREST);
    return t;
  };
  const front = await depth('/front'),
    back = await depth('/back');
  function target(n, z) {
    const f = g.createFramebuffer(),
      t = g.createTexture();
    g.bindFramebuffer(g.FRAMEBUFFER, f);
    g.bindTexture(g.TEXTURE_2D, t);
    g.texStorage2D(g.TEXTURE_2D, 1, g.RGBA8, n, n);
    g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.NEAREST);
    g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MAG_FILTER, g.NEAREST);
    g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, t, 0);
    if (z) {
      const b = g.createRenderbuffer();
      g.bindRenderbuffer(g.RENDERBUFFER, b);
      g.renderbufferStorage(g.RENDERBUFFER, g.DEPTH_COMPONENT24, n, n);
      g.framebufferRenderbuffer(g.FRAMEBUFFER, g.DEPTH_ATTACHMENT, g.RENDERBUFFER, b);
    }
    if (g.checkFramebufferStatus(g.FRAMEBUFFER) !== g.FRAMEBUFFER_COMPLETE)
      throw Error('Bad trace target');
    return { f, t };
  }
  g.disable(g.DITHER);
  const view = target(size, true),
    votes = target(width, false);
  g.clearColor(0, 0, 0, 0);
  g.clear(g.COLOR_BUFFER_BIT);
  const project = compile(
    g,
    projectVS,
    projectFS.replace('#version 300 es', '#version 300 es\n#define TRACE_BACK'),
  );
  const scatter = compile(g, scatterVS, scatterFS);
  g.useProgram(scatter.p);
  g.uniform1i(scatter.u.ids, 0);
  g.uniform1f(scatter.u.width, width);
  const u = project.u;
  g.useProgram(project.p);
  g.uniform1i(u.uDepth, 0);
  g.uniform1i(u.uSide, side);
  g.uniform2f(u.uFrame, 1, 1);
  const buffer = g.createBuffer();
  g.bindBuffer(g.ELEMENT_ARRAY_BUFFER, buffer);
  const mesh = lattice(side);
  g.bufferData(g.ELEMENT_ARRAY_BUFFER, mesh, g.STATIC_DRAW);
  g.blendFunc(g.ONE, g.ONE);
  const cells = Array.from({ length: grid * grid }, (_, i) => {
    const x = i % grid,
      y = Math.floor(i / grid);
    return { x, y, m: columns(cellBasis(cellDirection(x, y, 'full', grid))) };
  });
  for (let j = 0; j < grid - 1; j++)
    for (let i = 0; i < grid - 1; i++) {
      const k = j * grid + i,
        neighbors = [cells[k], cells[k + 1], cells[k + grid], cells[k + grid + 1]];
      for (let a = 0; a < samples; a++)
        for (let b = 0; b < samples; b++) {
          const x = (i + (a + 0.5) / samples) / (grid - 1),
            y = (j + (b + 0.5) / samples) / (grid - 1);
          const f = decodeOctahedron(x, y);
          const cam = orbit(Math.atan2(f[0], f[2]), Math.asin(f[1]));
          g.bindFramebuffer(g.FRAMEBUFFER, view.f);
          g.viewport(0, 0, size, size);
          g.disable(g.BLEND);
          g.enable(g.DEPTH_TEST);
          g.clear(g.COLOR_BUFFER_BIT | g.DEPTH_BUFFER_BIT);
          g.useProgram(project.p);
          g.uniformMatrix3fv(u.uCamera, false, columns(cam));
          for (let l = 0; l < 2; l++) {
            g.depthRange(l * 0.5, (l + 1) * 0.5);
            g.uniform1i(u.hidden, l);
            g.bindTexture(g.TEXTURE_2D, l ? back : front);
            for (const v of neighbors) {
              g.uniform2i(u.uCell, v.x, v.y);
              g.uniformMatrix3fv(u.uSource, false, v.m);
              g.drawElements(g.TRIANGLES, mesh.length, g.UNSIGNED_INT, 0);
            }
          }
          g.bindFramebuffer(g.FRAMEBUFFER, votes.f);
          g.viewport(0, 0, width, width);
          g.disable(g.DEPTH_TEST);
          g.enable(g.BLEND);
          g.useProgram(scatter.p);
          g.bindTexture(g.TEXTURE_2D, view.t);
          g.drawArrays(g.POINTS, 0, size * size);
        }
      if (g.isContextLost()) throw Error('Lost WebGL context');
    }
  const pixels = new Uint8Array(width * width * 4);
  g.readPixels(0, 0, width, width, g.RGBA, g.UNSIGNED_BYTE, pixels);
  if (g.isContextLost() || g.getError()) throw Error('WebGL trace failed');
  const data = new Uint8Array(width * width * 2);
  for (let i = 0; i < width * width; i++) {
    data[2 * i] = pixels[4 * i];
    data[2 * i + 1] = pixels[4 * i + 1];
  }
  const compressed = await new Response(
    new Blob([data]).stream().pipeThrough(new CompressionStream('gzip')),
  ).arrayBuffer();
  for (let offset = 0; offset < compressed.byteLength; offset += 2097152) {
    const reply = await fetch('/result', {
      method: 'POST',
      body: compressed.slice(offset, offset + 2097152),
    });
    if (!reply.ok) throw Error('Readback failed');
  }
};
