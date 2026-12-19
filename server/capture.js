/*
Copyright 2026 Anton Dziuin
SPDX-License-Identifier: Apache-2.0
*/
import { prepareCutouts } from './cutout.js';
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { MTLLoader } from 'three/addons/loaders/MTLLoader.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { PLYLoader } from 'three/addons/loaders/PLYLoader.js';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { ColladaLoader } from 'three/addons/loaders/ColladaLoader.js';
import { TDSLoader } from 'three/addons/loaders/TDSLoader.js';
import { VRMLLoader } from 'three/addons/loaders/VRMLLoader.js';
import { VTKLoader } from 'three/addons/loaders/VTKLoader.js';
import { AMFLoader } from 'three/addons/loaders/AMFLoader.js';
import { ThreeMFLoader } from 'three/addons/loaders/3MFLoader.js';

import { cellBasis, cellDirection } from '../client/projection.js';
import { studio, createStudioCamera } from './studio.js';

const formats = {
  fbx: FBXLoader,
  dae: ColladaLoader,
  '3ds': TDSLoader,
  wrl: VRMLLoader,
  vrml: VRMLLoader,
  stl: STLLoader,
  ply: PLYLoader,
  vtk: VTKLoader,
  vtp: VTKLoader,
  amf: AMFLoader,
  '3mf': ThreeMFLoader,
};
async function importMesh(url, ext, renderer) {
  const manager = new T.LoadingManager();
  let finished = Promise.resolve(),
    failures = [];
  manager.onStart = () => {
    finished = new Promise((resolve) => {
      manager.onLoad = resolve;
    });
  };
  manager.onError = (src) => failures.push(src.slice(0, 150));
  let obj;
  if (ext === 'glb' || ext === 'gltf') {
    const draco = new DRACOLoader(manager).setDecoderPath('/libs/draco/gltf/');
    const basis = new KTX2Loader(manager).setTranscoderPath('/libs/basis/').detectSupport(renderer);
    const loader = new GLTFLoader(manager)
      .setDRACOLoader(draco)
      .setMeshoptDecoder(MeshoptDecoder)
      .setKTX2Loader(basis);
    obj = (await loader.loadAsync(url)).scene;
  } else if (ext === 'obj') {
    const text = await (await fetch(url)).text();
    const loader = new OBJLoader(manager),
      name = text.match(/^mtllib\s+(.+)$/im)?.[1].trim();
    if (name) {
      const mat = await new MTLLoader(manager).loadAsync(
        new URL(name, new URL(url, location.href)).href,
      );
      mat.preload();
      loader.setMaterials(mat);
    }
    obj = loader.parse(text);
  } else if (ext === 'vtk') {
    // The loader examines a 250-byte prefix even for smaller ASCII files.
    let bytes = await (await fetch(url)).arrayBuffer();
    if (bytes.byteLength < 250) {
      const padded = new Uint8Array(250).fill(32);
      padded.set(new Uint8Array(bytes));
      bytes = padded.buffer;
    }
    const g = new VTKLoader(manager).parse(bytes);
    if (!g.attributes.normal) g.computeVertexNormals();
    obj = new T.Mesh(g, new T.MeshStandardMaterial({ side: T.DoubleSide }));
  } else if (ext === 'cad') {
    obj = new T.Group();
    const data = await (await fetch(url)).json();
    for (const mesh of data) {
      const g = new T.BufferGeometry();
      for (const [name, attr] of Object.entries(mesh.attributes))
        g.setAttribute(name, new T.Float32BufferAttribute(attr.array, 3));
      g.setIndex(mesh.index.array);
      if (!g.attributes.normal) g.computeVertexNormals();
      obj.add(
        new T.Mesh(
          g,
          new T.MeshStandardMaterial({
            color: mesh.color ? new T.Color(...mesh.color) : 0x879ab3,
            side: T.DoubleSide,
          }),
        ),
      );
    }
  } else {
    const data = await new formats[ext](manager).loadAsync(url);
    if (data.isBufferGeometry) {
      if (!data.attributes.normal) data.computeVertexNormals();
      obj = new T.Mesh(
        data,
        new T.MeshStandardMaterial({ vertexColors: !!data.attributes.color, side: T.DoubleSide }),
      );
    } else obj = ext === 'dae' ? data.scene : data;
  }
  await finished;
  if (failures.length) throw Error('Failed to load model resources: ' + failures.join(', '));
  if (!obj?.isObject3D) throw Error('Unsupported scene');
  return obj;
}

// Both attachments share a single visibility pass. Numeric depth never enters
// an image decoder. Rows stay bottom-up from readPixels to texImage2D.
// For each camera, render the nearest surface strictly behind its first
// visible sample. Keep the original material/shader untouched for pass 1.
function peelMaterials(model, firstDepth) {
  const clones = new Map(),
    meshes = [];
  function peel(m) {
    if (clones.has(m)) return clones.get(m);
    const clone = m.clone();
    clone.customProgramCacheKey = () => 'octaveil-peel:' + m.customProgramCacheKey();
    clone.onBeforeCompile = (shader, renderer) => {
      m.onBeforeCompile(shader, renderer);
      shader.uniforms.firstDepth = { value: firstDepth };
      const main = /void\s+main\s*\(\s*\)\s*\{/;
      if (!main.test(shader.fragmentShader)) throw Error('Cannot peel this material');
      shader.fragmentShader =
        'uniform highp sampler2D firstDepth;\n' +
        shader.fragmentShader.replace(
          main,
          `void main() {
          float front = texelFetch(firstDepth, ivec2(gl_FragCoord.xy), 0).r;
          if (gl_FragCoord.z <= front + 0.001) discard;`,
        );
    };
    clones.set(m, clone);
    return clone;
  }
  model.traverseVisible((mesh) => {
    if (!mesh.isMesh) return;
    const mat = mesh.material;
    meshes.push([mesh, mat, Array.isArray(mat) ? mat.map(peel) : peel(mat)]);
  });
  return (layer) => {
    for (const entry of meshes) entry[0].material = entry[1 + layer];
  };
}

window.capture = async ({ url, ext, grid, side, layers }) => {
  const renderer = new T.WebGLRenderer({ alpha: true, preserveDrawingBuffer: false });
  const model = await importMesh(url, ext, renderer);
  prepareCutouts(model);
  const { scene, triangles } = studio(model, renderer);
  const size = side * grid;
  const rt = new T.WebGLRenderTarget(side, side, {
    type: T.HalfFloatType,
    depthTexture: new T.DepthTexture(side, side),
  });
  const out = new T.WebGLRenderTarget(size, size, { count: 2, depthBuffer: false });
  const targets = [rt],
    outputs = [out];
  const useLayer = layers === 2 ? peelMaterials(model, rt.depthTexture) : null;
  if (useLayer) {
    targets.push(
      new T.WebGLRenderTarget(side, side, {
        type: T.HalfFloatType,
        depthTexture: new T.DepthTexture(side, side),
      }),
    );
    outputs.push(new T.WebGLRenderTarget(size, size, { count: 2, depthBuffer: false }));
  }
  const resolve = new T.ShaderMaterial({
    glslVersion: T.GLSL3,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      rgb: { value: rt.texture },
      dz: { value: rt.depthTexture },
      toneMappingExposure: { value: 1 },
    },
    vertexShader: 'out vec2 v;void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader: `
  #include <tonemapping_pars_fragment>
  in vec2 v;
  uniform sampler2D rgb;
  uniform highp sampler2D dz;
  layout(location=0) out vec4 color;
  layout(location=1) out vec4 depth;
  void main(){
   float z=texture(dz,v).r;
   vec4 c=texture(rgb,v);
   bool valid=z<1.0 && c.a>0.01;
   float q=valid ? 1.0+floor((1.0-z)*65534.0+0.5) : 0.0;
   depth=vec4(mod(q,256.),floor(q/256.),0.,255.)/255.;
   color=valid?sRGBTransferOETF(vec4(ACESFilmicToneMapping(c.rgb),1.)):vec4(0.);
  }`,
  });
  const quad = new T.Mesh(new T.PlaneGeometry(2, 2), resolve);
  quad.frustumCulled = false;
  renderer.autoClear = false;
  const ortho = new T.Camera();
  const cameraFor = createStudioCamera();
  for (let j = 0; j < grid; j++) {
    for (let i = 0; i < grid; i++) {
      const basis = cellBasis(cellDirection(i, j, 'full', grid));
      const camera = cameraFor(basis);
      for (let layer = 0; layer < layers; layer++) {
        useLayer?.(layer);
        const target = targets[layer],
          atlas = outputs[layer];
        renderer.setRenderTarget(target);
        renderer.clear();
        renderer.render(scene, camera);
        resolve.uniforms.rgb.value = target.texture;
        resolve.uniforms.dz.value = target.depthTexture;
        atlas.viewport.set(i * side, j * side, side, side);
        renderer.setRenderTarget(atlas);
        renderer.render(quad, ortho);
      }
    }
  }
  const pixels = new Uint8Array(size * size * 4);
  for (let channel = 0; channel < 2 * layers; channel++) {
    renderer.readRenderTargetPixels(
      outputs[channel >> 1],
      0,
      0,
      size,
      size,
      pixels,
      0,
      channel % 2,
    );
    for (let i = 0; i < pixels.length; i += 4194304) {
      const reply = await fetch('/transfer/' + channel, {
        method: 'POST',
        body: pixels.subarray(i, i + 4194304),
      });
      if (!reply.ok) throw Error('Readback failed');
    }
  }
  return { triangles };
};
