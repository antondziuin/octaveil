/*
Copyright 2026 Anton Dziuin
SPDX-License-Identifier: Apache-2.0
*/
import * as T from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { frameSize } from '../client/pose.js';
export function studio(model, renderer) {
  const scene = new T.Scene();
  const box = new T.Box3().setFromObject(model, true);
  if (box.isEmpty()) throw Error('No mesh bounds');
  const center = box.getCenter(new T.Vector3());
  let radius = 0,
    triangles = 0;
  const point = new T.Vector3();
  model.traverseVisible((o) => {
    if (!o.isMesh) return;
    const geo = o.geometry,
      pos = geo.attributes.position;
    triangles += ((geo.index?.count ?? pos.count) / 3) * (o.count ?? 1);
    if (o.isInstancedMesh) {
      radius = Math.max(radius, box.getBoundingSphere(new T.Sphere()).radius);
      return;
    }
    for (let i = 0; i < pos.count; i++)
      radius = Math.max(
        radius,
        o.getVertexPosition(i, point).applyMatrix4(o.matrixWorld).distanceTo(center),
      );
  });
  if (!triangles || !(radius > 0) || !isFinite(radius))
    throw Error('Expected non-degenerate triangle meshes');
  const pivot = new T.Group();
  pivot.add(model);
  pivot.scale.setScalar(0.965 / radius);
  pivot.position.copy(center).multiplyScalar(-0.965 / radius);
  scene.add(pivot);
  const env = new RoomEnvironment(),
    pm = new T.PMREMGenerator(renderer);
  const room = pm.fromScene(env, 0.03);
  env.dispose();
  pm.dispose();
  scene.environment = room.texture;
  scene.environmentIntensity = 0.65;
  const key = new T.DirectionalLight(0xfff4df, 2.25);
  key.position.set(-4, 7, 4);
  const rim = new T.DirectionalLight(0xc3ddff, 2);
  rim.position.set(3, 4, -4);
  scene.add(key, rim, new T.HemisphereLight(0xf3f7ff, 0x897594, 0.72));
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1;
  return {
    scene,
    triangles,
    dispose() {
      room.dispose();
    },
  };
}
// Three.js caches a transmission target per camera ID. Keep one camera
// per studio so glass materials can reuse that target throughout an orbit.
export function createStudioCamera() {
  const camera = new T.OrthographicCamera(-1, 1, 1, -1, 1, 3);
  return function cameraFor(basis, aspect = 1, zoom = 1) {
    const [x, y] = frameSize(aspect, zoom);
    if (camera.right !== x || camera.top !== y) {
      camera.left = -x;
      camera.right = x;
      camera.bottom = -y;
      camera.top = y;
      camera.updateProjectionMatrix();
    }
    camera.position.set(...basis.fwd).multiplyScalar(2);
    camera.up.set(...basis.up);
    camera.lookAt(0, 0, 0);
    return camera;
  };
}
