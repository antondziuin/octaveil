/*
Copyright 2026 Anton Dziuin
SPDX-License-Identifier: Apache-2.0
*/
// A depth atlas can represent cutouts, but not continuous transparency.
// Only promote textures with substantial clear and opaque regions.
export function binaryAlpha(rgba) {
  let clear = 0,
    solid = 0;
  const n = rgba.length / 4;
  for (let i = 3; i < rgba.length; i += 4) {
    if (rgba[i] < 10) clear++;
    if (rgba[i] > 245) solid++;
  }
  return clear > n * 0.02 && solid > n * 0.02 && solid + clear >= n * 0.9;
}

export function prepareCutouts(root) {
  const checked = new Map();
  function prepare(material) {
    const map = material.map,
      img = map?.image;
    if (
      !material.isMeshStandardMaterial ||
      !material.transparent ||
      material.depthWrite ||
      material.opacity !== 1 ||
      material.transmission ||
      material.alphaMap ||
      material.alphaHash ||
      !img?.width ||
      !img.height ||
      map.isCompressedTexture ||
      map.isDataTexture ||
      map.isVideoTexture
    )
      return;
    if (!checked.has(map)) {
      const canvas = document.createElement('canvas');
      canvas.width = Math.min(512, img.width);
      canvas.height = Math.min(512, img.height);
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      checked.set(map, binaryAlpha(ctx.getImageData(0, 0, canvas.width, canvas.height).data));
    }
    if (checked.get(map)) {
      material.transparent = false;
      material.depthWrite = true;
      material.alphaTest = material.alphaTest || 0.5;
      material.needsUpdate = true;
    }
  }
  root.traverseVisible((o) => {
    if (o.isMesh) for (const m of [o.material].flat()) prepare(m);
  });
}
