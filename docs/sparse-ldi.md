# Sparse second layers

The gallery uses Sparse 20, an offline pass over a [two-layer bake](ldi-experiment.md). Standard CLI bakes remain single-layer unless you request a second layer.

## Reproduce a bake

Use a trusted local model, Node.js 22.13+, Chrome with WebGL 2 and a hardware GPU. Run npm ci first.

```sh
node server/cli.js site/public/models/watch.glb output/full --grid 11 --side 372 --quality 96 --layers 2
node --input-type=module -e "import {repack} from './server/repack.js'; await repack('output/full','output/q75',1)"
node server/sparse-cli.js output/q75 output/sparse20 20
```

Use a distinct folder for each output. Serve the new client and the sparse folder on the same origin. Use the default fill mode. To generate all three budgets in one pass, use the library.

```js
import { sparse } from './server/sparse.js';
const results = await sparse('output/q75', [10,15,20].map(percent => ({
  percent, output: 'output/sparse' + percent
})));
console.table(results);
```

A budget caps the extra bytes relative to the original WebP and OVZ pair. The encoder tries profiles in order and checks their actual encoded sizes for each model. If no profile fits or no hidden surface is useful, it emits a front-only manifest. The 0.3.0 client reads these files, ordinary double-layer files and front-only bakes. The earlier experimental double-layer decoder cannot unpack the sparse stream. Public 0.2.1 ignores the back entry.

## Algorithm and tradeoffs

The server samples 20 × 20 intermediate views in each grid cell at 576². The four neighboring front views mask all covered pixels. The nearest remaining back fragment votes for its original triangle through an ID texture and an additive scatter pass. Visibility counts saturate at 255 per triangle. The encoder keeps vertices of useful triangles, quantizes their depth and encodes a bit mask plus zigzag prediction residuals. Prediction resets at tile edges. Only the secondary color atlas may be downscaled. Colors extend one texel around retained patches to support interpolation.

The browser decompresses the sparse stream into a temporary CPU array. By default, the player uploads nonempty depth blocks and an R16UI page table, leaving color coordinates unchanged. See [GPU storage options](../README.md#sparse-second-layers). Use this representation for filling gaps. It was not optimized for depth merging.

## Results against 0.2.1

Sizes are the sum of the manifest-referenced WebP and OVZ payloads across four models, excluding JSON. All primary files matched byte for byte. The retired camera remains outside the repository.

| Profile | Total MB | Increase | Holes at 352² | Net Q75 gain retained | Holes at 512² | Net Q75 gain retained |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Front only | 25.72 | 0% | 101780 | 0% | 344069 | 0% |
| Full Q75 | 42.11 | 63.74% | 60357 | 100% | 187121 | 100% |
| Sparse 20 | 29.66 | 15.35% | 60801 | 98.93% | 188790 | 98.94% |
| Sparse 15 | 29.14 | 13.32% | 62459 | 94.93% | 196128 | 94.26% |
| Sparse 10 | 28.03 | 9.00% | 67728 | 82.21% | 215240 | 82.08% |

The main 576 poses match the earlier experiment. The independent 960-pose set uses 240 equal-area directions per model with yaw starting at 37.264° and incrementing by 137.50776405003785° and pitch asin((i+0.5)/120−1). Reference masks use alpha above 127, eroded twice with a cross kernel for interior holes only. Retention equals (front holes − sparse holes) / (front holes − Q75 holes). This measures net coverage, not exact pixel agreement. The 192 near-cardinal WebKit views retained 99.09% of the Q75 gain with Sparse 20. No physical iPhone testing was performed.

The 20% cap produced 10.02% overhead on the camera, 11.47% on the watch, 19.89% on the rover and 17.21% on the island. The rover used 4× smaller back color dimensions and a coarser depth step, resulting in local differences. RGB MAE across the original silhouette on the independent views was 8.6700 for Q75 and 8.6717 for Sparse 20, with missing samples replaced by gray 240. Silhouette IoU was 99.2378% and 99.2347% respectively. Those averages can conceal differences on small exposed areas.

Two independent Sparse 20 conversions per scene on an RTX 5080 reproduced the same hashes. They took 9.17–13.11 seconds per model from a prepared Q75 folder. Draws at 1080² averaged 0.134 ms for the front, 0.202 ms for Q75 and 0.204 ms for Sparse 20 in Chrome, over seven batches of 48 frames per model. No loading or display time is included.

## GPU storage in 0.3.0

We compared the same four Sparse 20 bakes with their original dense GPU layout. At 475 frames per model in Chrome on an RTX 5080 and 48 per model in Playwright WebKit on Windows, all 2,092 frames matched byte for byte with depth paging. The optional color layout changed 14,363 of 481,704,448 pixels, by at most two levels per 8-bit channel. Alpha was unchanged.

| Second-layer texture storage | Total across four scenes |
| --- | ---: |
| Dense | 281.43 MB |
| Depth pages and original color (default) | 169.35 MB |
| Depth and color pages | 41.47 MB |

These are allocated texture sizes including page tables, before driver alignment. They exclude the front layer, render targets and temporary CPU arrays. The network payload is identical for all three modes.
