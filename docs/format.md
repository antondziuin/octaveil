# octaveil/1

A manifest describes one static pose and uses paths relative to its own URL.

| Key | Meaning |
| --- | --- |
| format | `octaveil/1` |
| grid | Number of views on each axis, 3 to 33 |
| side | View width and height in pixels, 32 to 1024 |
| triangles | Source triangle count for display |
| color | `color-<16 hex>.webp` |
| depth | `depth-<16 hex>.ovz` |
| bytes | Combined file lengths, excluding manifest |

Both atlases are square with width `grid * side`, up to 4096. File row zero corresponds to the bottom of the WebGL texture. Do not apply image flipping or lossily optimize the numeric field.

A cell at (i, j) represents the full-sphere octahedral coordinate (i, j) / (grid − 1). The world is Y-up. See [projection.js](../client/projection.js) for folding, pole handling and the exact basis. The normalized object fits inside a sphere of radius 0.965. The orthographic camera looks toward the origin from two radii away. Its near and far planes are 1 and 3.

Color stores lit sRGB. The separate .ovz file is a gzip stream. For N pixels, the decompressed data is 2N bytes. Bytes 0..N−1 are the low bytes of horizontal deltas, followed by their high bytes. Sum unsigned deltas modulo 65536, resetting to zero at each scanline. Zero is empty. Decode other samples as z = (q − 1) / 32767 − 1 along the view direction toward the camera.

The player selects a triangle of nearby cameras. For each view it reconstructs sample positions, rejects invalid triangles across depth breaks and writes a color and depth buffer in the requested camera frame. On odd grids the triangle split follows the equator so views on opposite hemispheres do not interpolate across the fold. The player draws the fourth corner into the canvas when a depth buffer is available and `fillGaps` is enabled. The final pass suppresses hidden fragments and combines the three selected colors by barycentric weight. A discarded fragment leaves the fourth view visible. With a second layer, the default fill pass also draws hidden samples behind the four primary views.

## Optional second layer

The `back` object contains `color`, `depth`, `bytes` and optionally `side` (defaults to the primary side). Top-level `bytes` includes both layers. Dense secondary files use the same encoding as the primary files.

For [sparse files](sparse-ldi.md), `back.side` equals the primary side. Divide the secondary color width and height by `back.sparse.scale` (1, 2 or 4). The secondary depth stream decompresses to ceil(N / 8) mask bytes, least significant bit first, then the low and high byte planes of the zigzag-coded prediction residuals for active samples in scan order. Multiply decoded residuals by `back.sparse.step` (16, 32, 64 or 128) before adding the predictor. See [the decoder](../client/sparse.js) for tile boundaries and prediction rules. GPU paging does not affect the file format.
