# Two-layer experiment against Octaveil 0.2.1

These measurements predate 0.3.0. The gallery now uses [Sparse 20](sparse-ldi.md), derived from the two-layer bake.

## Try it

Run these commands at the project root after npm ci.

```sh
node server/cli.js site/public/models/watch.glb output/watch-full --grid 11 --side 372 --quality 96 --layers 2
node --input-type=module -e "import {repack} from './server/repack.js'; await repack('output/watch-full','output/watch-q75',1); await repack('output/watch-full','output/watch-half',2)"
```

Use a trusted static scene. The front material render is unchanged. For the second pass, cloned materials reject fragments within 0.001 of the first normalized depth or closer. This limits coplanar duplicates and can skip very close surfaces. Materials with transparency, special shaders and refraction need separate evaluation.

Serve the client and one output directory on the same origin. The optional manifest field `back` has its own color, depth, bytes and optional tile side. The top-level bytes include both payloads. Existing 0.2.1 players ignore the additional files. If no second surface was captured, there is no back entry.

```js
import { createViewer } from './client/index.js';
const viewer = await createViewer(canvas, './output/watch-q75/manifest.json', { layerMode: 'fill' });
viewer.draw({yaw: -71 * Math.PI / 180, pitch: 47 * Math.PI / 180, zoom: 1.06});
```

- `front` downloads and renders the original layer only.
- `fill` uses the second layer behind gaps, including the fourth fallback view. This is the default for two-layer files with a depth buffer and fillGaps enabled. It preserves the first layer's coverage and color where already visible.
- `merge` depth-tests both layers for each source view before blending. It can replace valid colors.

Repacking is a separate offline step on the decoded second layer. Both scales use WebP quality 75 and a depth quantization step of 16. Scale 1 keeps all sample locations. Scale 2 halves tile width and height, requires even input sides, and keeps 2×2 blocks with at least two samples close to the nearest depth. The original front files are copied byte for byte.

## Results

The reference was the same GLB drawn through site/reference.js. Each of four scenes contributed 144 frames at 352 × 352. Forty-eight poses use yaw offsets ±0.5°, ±2° and ±6° at the four cardinal directions and pitch ±2°. Ninety-six more use yaw from −176° in 15° steps over one revolution at pitch −13°, 1°, 22° and 47°. The watch and island used 11 × 11 views at 372 px. The rover used 13 × 13 at 312 px. The retired camera fixture used 13 × 13 at 304 px and remains outside the repository. Zoom was 1.06 except 1.41 for the camera.

| Mode | Total decimal MB | Interior missing | Outside | Total silhouette errors | RGB MAE | ms/draw at 1080² |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 0.2.1 | 25.72 | 101780 | 51019 | 312110 | 7.775 | 0.129 |
| Full, fill | 52.01 | 60342 | 55838 | 249732 | 7.575 | 0.193 |
| Q75, fill | 42.11 | 60357 | 55818 | 249759 | 7.576 | 0.189 |
| Half, fill | 31.73 | 68454 | 80608 | 277990 | 7.569 | 0.165 |
| Full, merge | 52.01 | 60342 | 55838 | 249732 | 7.653 | 0.191 |

Threshold alpha at 127, then erode the reference twice with a cross-shaped kernel for the interior count. Total silhouette error uses the full exclusive-or mask including boundaries. RGB MAE is averaged over all reference foreground channels, substituting gray 240 for missing samples. It excludes extra pixels outside that silhouette. Figures reflect these models and poses only.

The first layer matched the existing atlas hashes in every trial. Three fresh CLI runs per model and mode averaged 10.13 s for single and 19.22 s for double before optional repacking. Draw timings used Chrome on RTX 5080, seven timed batches of 48 draws, alternating order with readPixels after each batch. No loading, composition or display time is included. WebKit reproduced the fill coverage counts for 192 near-axis views. Physical mobile devices were not tested.

The full-resolution second layer adds about 94–101 MB in uncompressed GPU textures in these scenes, regardless of WebP quality. The half-size alternative adds about 23–25 MB but increases outside pixels. Prefer the existing single layer for default delivery. For a detailed optional view, try Q75 with fill. The experiment has no automatic network or device-based quality selection.
