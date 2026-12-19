/*
Copyright 2026 Anton Dziuin
SPDX-License-Identifier: Apache-2.0
*/
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { studio, createStudioCamera } from '../server/studio.js';
import { orbit } from '../client/pose.js';
const contexts = new WeakMap();
export async function reference(canvas, url, signal) {
  const resp = await fetch(url, { signal });
  if (!resp.ok) throw Error('Model unavailable');
  const glb = await resp.arrayBuffer();
  const { scene: root } = await new GLTFLoader().parseAsync(glb, '');
  const textures = new Set();
  const materials = new Set();
  const geometries = new Set();
  root.traverse((o) => {
    if (!o.isMesh) return;
    geometries.add(o.geometry);
    for (const material of [o.material].flat()) {
      materials.add(material);
      for (const value of Object.values(material)) if (value?.isTexture) textures.add(value);
    }
  });
  function releaseGraph() {
    const images = new Set();
    for (const t of textures) {
      if (t.source?.data) images.add(t.source.data);
      t.dispose();
    }
    for (const img of images) img.close?.();
    for (const m of materials) m.dispose();
    for (const g of geometries) g.dispose();
  }
  if (signal.aborted) {
    releaseGraph();
    signal.throwIfAborted();
  }
  const renderer =
    contexts.get(canvas) ?? new T.WebGLRenderer({ canvas, alpha: true, antialias: true });
  contexts.set(canvas, renderer);
  const rig = studio(root, renderer);
  const cameraFor = createStudioCamera();
  const v = new T.Vector2();
  return {
    draw({ yaw, pitch, zoom }) {
      renderer.getSize(v);
      if (v.x !== canvas.width || v.y !== canvas.height)
        renderer.setSize(canvas.width, canvas.height, false);
      renderer.render(rig.scene, cameraFor(orbit(yaw, pitch), canvas.width / canvas.height, zoom));
    },
    dispose() {
      rig.dispose();
      releaseGraph();
    },
    bytes: glb.byteLength,
    triangles: rig.triangles,
  };
}
