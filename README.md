# Octaveil

By [Anton Dziuin](https://github.com/antondziuin) · [Project website](https://octaveil.dziuin.dev/)

[Compare the live examples](https://octaveil.dziuin.dev/) · [Open the standalone impostor](https://octaveil.dziuin.dev/?model=island&mode=impostor) · [Asset format](docs/format.md)

Octaveil turns a static 3D scene into a set of views with depth. A browser can orbit the object without receiving the original vertex data, UVs, material graph or texture maps. The generated color and depth atlases are downloadable derivatives. This is a rendering technique, not copy protection.

- **Baker** — a Node.js CLI, library and optional local HTTP service. It imports a scene, samples the full sphere in headless Chrome and packs the results.
- **Player** — dependency-free ES modules and WebGL 2 shaders in [client](client). The player draws a generic sampling grid displaced by depth.
- **Playground** — an interactive comparison with one synchronized camera. Drag to rotate, pinch or scroll to zoom, and move the divider to compare. Only the source and comparison modes import Three.js and request a GLB.

## Quick start

Use Node.js 22.13+ and npm. The included examples are already baked.

```sh
git clone https://github.com/antondziuin/octaveil.git
cd octaveil
npm ci
npm run dev
```

For a static deployment, run `npm run build` and serve **only** `site/dist/`. The gallery is also usable without a running baker. Serve .ovz as application/octet-stream with no Content-Encoding. Serve ES modules with a JavaScript MIME type.

## Bake a model

Install Google Chrome or set `CHROME_PATH` to a Chromium executable. Chrome must support WebGL 2 and floating-point render targets. The sandbox remains enabled, so run the baker as a normal user. Use a trusted local scene with all its sidecars in the same directory tree.

```sh
npm run bake -- site/public/models/island.glb output/island --grid 13 --side 304 --quality 94
```

The output directory holds a JSON manifest, a color WebP and a compressed depth field. Copy these three files together. The manifest is replaced last. Old content-addressed files are retained for previously loaded manifests.

```js
import { bake } from './server/bake.js';
const result = await bake('model.glb', 'output/preview', { grid: 13, side: 256 });
console.log(result.bytes);
```

The grid dimension controls the camera density. Side controls the pixels per view. Their product must be at most 4096. Defaults are 13, 288 and WebP quality 94. Use `npm run examples` to rebuild the gallery with [Sparse 20](docs/sparse-ldi.md). Pass IDs to rebuild a subset, e.g. `npm run examples -- car plane`. This bakes two layers, repacks the second at Q75, then limits its additional bytes to 20% of the first layer. To rebuild the island GLB from its procedural scene first, run `npm run island` with Blender 5.1 on PATH.

## Embed the player

Copy `client/` to your web root along with a baked folder. Serve over HTTP(S). Use a current WebGL 2 browser with WebP and DecompressionStream support.

```html
<canvas id="product" width="640" height="640"></canvas>
<script type="module">
  import { createViewer } from './client/index.js';
  const canvas = document.querySelector('#product');
  const player = await createViewer(canvas, './output/island/manifest.json');
  const pose = { yaw: 0.55, pitch: 0.18, zoom: 0.95 };
  player.draw(pose);
  canvas.onpointermove = event => {
    if (!event.buttons) return;
    pose.yaw -= event.movementX * 0.01;
    player.draw(pose);
  };
  let disposed = false;
  function disposeViewer() {
    if (disposed) return;
    disposed = true;
    window.removeEventListener('pagehide', onPageHide);
    canvas.onpointermove = null;
    player.dispose();
  }
  function onPageHide(event) {
    if (!event.persisted) disposeViewer();
  }
  window.addEventListener('pagehide', onPageHide);
</script>
```

By default, the player adds a project link after the canvas and removes it on disposal. For fullscreen or custom layouts, pass `{ attribution: document.querySelector("#credit") }` as the third argument, with a dedicated visible anchor inside your viewer container. The host owns this anchor. To omit the optional on-screen link, pass `{ attribution: false }`. This does not change the redistribution terms.

The player blends three views and uses the remaining corner of the same atlas cell only behind uncovered pixels. This extra draw uses the canvas depth buffer and requires no additional downloads. To save GPU work, pass `{ fillGaps: false }`. Both paths follow the equatorial fold on odd grids. Fine structures can still show holes or stray edge pixels.

For narrow parts such as antennas, enable `{ thinDetails: true }`. The player recovers isolated samples from the existing depth atlas. Rebuild assets with cutout textures to capture previously missing depth. See [thin detail measurements and limitations](docs/thin-details.md).

Angles are radians. Set the drawing buffer size before drawing. Call `draw` after changing the pose or resizing. The example keeps the player alive when the page enters the browser’s back/forward cache. Call `disposeViewer()` from your host’s teardown before removing or replacing the canvas. If the WebGL context is lost, tear down and recreate the player.

### Sparse second layers

For a manifest with `back.sparse`, the player defaults to `gpuStorage: 'depth'`.
It keeps the original color atlas and moves only nonempty 8 × 8 blocks of
16-bit depth into a compact texture. A 16-bit lookup table maps empty blocks
to a shared zero block. This preserves the original color sampling coordinates.
No rebake or change to the files on the server is required.

Pass `gpuStorage: 'dense'` for the original layout or `gpuStorage: 'pages'`
to also pack opaque RGB tiles with a one-texel border. The latter can change
the last bits of filtered colors because the GPU samples at different normalized
coordinates. It also requires temporary CPU memory for a canvas readback.
The player keeps a dense layout when packing would cost more memory or exceed
the page ID limit. Front layers and ordinary two-layer files stay dense.

`player.gpuBack` is null if the second layer is unused. Otherwise its `storage`,
`depthBytes` (including the page table) and `colorBytes` describe the allocated
back textures before driver padding. These counts exclude render targets and
temporary decode buffers. Call `dispose()` to release the textures and shaders.

## Formats

| Inputs | Import path | What to expect |
| --- | --- | --- |
| GLB, glTF | Three.js GLTFLoader | Preferred for PBR. Draco, Meshopt and Basis decoders are wired in. Bundle local sidecars. |
| OBJ + MTL, FBX, DAE, 3DS | Three.js | Static geometry and supported materials. Use relative texture paths. OBJ uses the first material library. |
| STL, PLY, VTK, VTP | Three.js | Triangle surfaces, available vertex colors on PLY and STL. VTK requires polygonal data. |
| 3MF, AMF, WRL, VRML | Three.js | Printable meshes and supported scene nodes. |
| STEP, STP, IGES, IGS, BREP | OpenCascade through occt-import-js | Tessellated surfaces, mesh colors where available. CAD constraints and metadata are discarded. |
| USD, USDA, USDC, USDZ, BLEND, ABC | Blender 5.1 | Set `BLENDER` to the Blender executable. Exports the visible static scene to a temporary GLB. |

A sample for each of these 25 extensions passed a small import and bake. A successful sample does not cover all file revisions or material features. For proprietary authoring formats such as MAX, MA/MB and C4D, export a GLB from the authoring tool first. Remote URLs are blocked during capture. Point clouds, animation playback, dynamic relighting, refractive materials and arbitrary camera translation are outside this version's scope.

### Quality and size

Measured file sizes in decimal MB. The impostor column includes color and compressed depth for both layers. The small JSON manifest and the player are separate.

| Example | Triangles | Delivered GLB | Impostor | Views | Pixels per view |
| --- | ---: | ---: | ---: | ---: | ---: |
| [Pinewater](https://octaveil.dziuin.dev/?model=island&mode=compare) | 124,725 | 8.83 MB | 9.75 MB | 121 | 372 × 372 |
| [Perseverance](https://octaveil.dziuin.dev/?model=rover&mode=compare) | 199,521 | 10.08 MB | 8.01 MB | 169 | 312 × 312 |
| [Chronograph Watch](https://octaveil.dziuin.dev/?model=watch&mode=compare) | 100,002 | 7.45 MB | 8.71 MB | 121 | 372 × 372 |
| [Car Concept](https://octaveil.dziuin.dev/?model=car&mode=compare) | 213,347 | 11.78 MB | 7.26 MB | 169 | 312 × 312 |
| [M1 Abrams](https://octaveil.dziuin.dev/?model=tank&mode=compare) | 40,167 | 7.91 MB | 4.34 MB | 121 | 372 × 372 |
| [Cessna 172](https://octaveil.dziuin.dev/?model=plane&mode=compare) | 183,894 | 9.27 MB | 3.13 MB | 121 | 372 × 372 |
| [Boom Box](https://octaveil.dziuin.dev/?model=stereo&mode=compare) | 6,036 | 10.61 MB | 4.58 MB | 121 | 352 × 352 |
| [Sheen Chair](https://octaveil.dziuin.dev/?model=chair&mode=compare) | 39,936 | 4.13 MB | 5.02 MB | 121 | 320 × 320 |
| [Lantern](https://octaveil.dziuin.dev/?model=lantern&mode=compare) | 5,394 | 9.56 MB | 1.81 MB | 169 | 288 × 288 |

The rover GLB uses decoded geometry for the comparison viewer. NASA’s original Draco-compressed download is 4.99 MB, smaller than the baked version. The island and the watch also cost more bytes as an impostor. The gallery publishes its source models intentionally. To serve only the baked representation in your own application, deploy just the player, manifest and all files referenced by the manifest.

Depth discontinuities, fine wires, specular highlights and newly exposed surfaces can show sampling artifacts. The renderer uses an orthographic camera. A second layer can fill gaps but cannot reconstruct every hidden surface.

## Local service

The optional HTTP service binds to 127.0.0.1. Set `OCTAVEIL_TOKEN` to a long random secret, provision a dedicated **trusted** input directory and start `npm run serve`. The defaults are `PORT=8795`, `OCTAVEIL_INPUT=inbox`, `OCTAVEIL_OUTPUT=output`. Use a separate directory for each model and its local dependencies. Keep secrets outside these directories. Do not expose the service to public uploads. Run imports with limited privileges.

```sh
curl -H "Authorization: Bearer $OCTAVEIL_TOKEN" http://127.0.0.1:8795/health
curl -H "Authorization: Bearer $OCTAVEIL_TOKEN" -H 'Content-Type: application/json' \
  -d '{"source":"lamp/lamp.glb","id":"lamp","grid":13,"side":256}' \
  http://127.0.0.1:8795/v1/bakes
```

The request waits for a manifest (201). A concurrent request returns 409. A failed import returns 422. Publish the completed folder separately.

## Tests and licensing

Run `npm test`. Set `OCTAVEIL_INTEGRATION=1` to include a real Chrome bake with OBJ, MTL and a PNG sidecar, plus checks of the embedded player credit.

© 2026 [Anton Dziuin](https://github.com/antondziuin). [Octaveil](https://octaveil.dziuin.dev/) 0.4.0 uses the [Apache License 2.0](LICENSE). You may use it commercially and integrate it into a closed-source application. The visible credit is appreciated and optional. For redistribution, include the license, mark changed files, preserve applicable notices and include attribution from [NOTICE](NOTICE) as described in [section 4](https://www.apache.org/licenses/LICENSE-2.0#redistribution). The static gallery ships copies in `LICENSE.txt` and `NOTICE.txt`.

[Gallery models and renders](examples/LICENSE.md) have separate terms. See also the [third-party notices](site/public/notices.txt). Dependencies and optional tools retain their respective licenses.
