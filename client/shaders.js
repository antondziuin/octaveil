/*
Copyright 2026 Anton Dziuin
SPDX-License-Identifier: Apache-2.0
*/
// A regular, reusable grid is displaced by the decoded depth. The vertex
// shader reconstructs a position in the source camera, then projects that
// sample into the live camera. No original vertex buffer or UV set is used.
export const projectVS = `#version 300 es
precision highp float;
precision highp int;
uniform highp usampler2D uDepth;
uniform mat3 uSource, uCamera;
uniform ivec2 uCell;
uniform int uSide;
uniform vec2 uFrame;
out vec2 uv;
out float coverage;
out float sourceZ;
void main(){
 ivec2 p=ivec2(gl_VertexID % uSide, gl_VertexID / uSide);
 ivec2 at=uCell*uSide+p;
 float q=float(texelFetch(uDepth,at,0).r);
 coverage=step(0.5,q);
 sourceZ=(q-1.)/32767.-1.;
 uv=(vec2(at)+0.5)/vec2(textureSize(uDepth,0));
 vec2 plane=(vec2(p)+0.5)/float(uSide)*2.-1.;
 vec3 world=uSource*vec3(plane,sourceZ);
 vec3 view=transpose(uCamera)*world;
 gl_Position=vec4(view.xy/uFrame,-view.z,1.);
}`;
export const projectFS = `#version 300 es
precision highp float;
uniform highp usampler2D uDepth;
#ifdef TRACE_BACK
precision highp int;
uniform bool hidden;
#else
uniform sampler2D uColor;
#endif
in vec2 uv;
in float coverage;
in float sourceZ;
out vec4 pixel;
void main(){
 // Discard triangles that cross the background or bridge a depth step.
 vec2 dx=dFdx(uv)*vec2(textureSize(uDepth,0));
 vec2 dy=dFdy(uv)*vec2(textureSize(uDepth,0));
 float det=dx.x*dy.y-dx.y*dy.x;
 vec2 grad=vec2(dy.y,-dy.x)*dFdx(sourceZ)+vec2(-dx.y,dx.x)*dFdy(sourceZ);
 if(coverage<0.999 || det<=0. || length(grad)>0.075*det)discard;
 #ifdef TRACE_BACK
 if (!hidden) { pixel = vec4(0.);return; }
 vec2 pos=uv*vec2(textureSize(uDepth,0))-0.5;
 ivec2 p=ivec2(floor(pos));
 int id=p.y*4096+p.x;
 pixel=vec4(float(id & 255),float((id>>8)&255),float(id>>16),
   fract(pos.x)+fract(pos.y)>1.?255.:127.)/255.;
 #else
 vec4 c=texture(uColor,uv);
 pixel=vec4(c.rgb,1.);
 #endif
}`;
export const fullVS = `#version 300 es
out vec2 v;
void main(){v=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(v*2.-1.,0.,1.);}`;
export const blendFS = `#version 300 es
precision highp float;
uniform highp sampler2DArray uLayers, uZ;
uniform vec3 uWeights;
in vec2 v;
out vec4 pixel;
void main(){
 vec4 a=texture(uLayers,vec3(v,0)), b=texture(uLayers,vec3(v,1)), c=texture(uLayers,vec3(v,2));
 vec3 mask=vec3(a.a,b.a,c.a);
 vec3 z=vec3(texture(uZ,vec3(v,0)).r,texture(uZ,vec3(v,1)).r,texture(uZ,vec3(v,2)).r);
 float nearZ=min(z.x,min(z.y,z.z));
 vec3 w=mask*(uWeights+0.006)*(1.-smoothstep(vec3(0.003),vec3(0.025),z-nearZ));
 float sum=w.x+w.y+w.z;
 if(sum<0.0001)discard;
 pixel=vec4((w.x*a.rgb+w.y*b.rgb+w.z*c.rgb)/sum,1.);
}`;
