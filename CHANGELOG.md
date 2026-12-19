# Changelog

## 0.4.0 · 2026-12-19

- Recover thin parts from existing front depth samples with the optional `thinDetails: true` player setting. Inspect point count and buffer bytes through `viewer.detailStats`.
- Capture depth for mostly binary alpha cutouts on eligible materials. Rebake affected assets to recover missing surfaces.
- Enable the new pass on the M1 Abrams and Cessna 172 demos and rebake the tank to restore its tracks.
- Expand the Sparse 20 gallery to nine examples. See [measurements and limitations](docs/thin-details.md).

## 0.3.1 · 2026-12-19

- Reuse the studio camera during orbit and baking. This prevents Three.js from allocating a new refraction buffer every frame on scenes with glass, including Rover and Watch.

## 0.3.0 · 2026-12-19

- Bake a second depth layer and retain visible patches within a per-model byte budget.
- Store nonempty 8 × 8 depth blocks on the GPU by default for sparse bakes. Optional color paging trades exact filtering for lower memory use.
- Use Sparse 20 in all three gallery scenes. The default CLI bake still produces a single layer.
- Continue supporting existing single-layer files and WebGL 2 viewers.

## 0.2.1 · 2026-12-19

- Follow the octahedral fold when choosing three source views on odd grids.
- Render the fourth view behind gaps in those three views. Set `fillGaps: false` for the three-pass path.
- Existing bakes work unchanged.

## 0.2.0 · 2026-12-19

- Bake static scenes from the CLI, Node.js or a private HTTP service.
- Display the baked views in a WebGL 2 player with an optional project link.
- Compare the original and baked Pinewater, Perseverance and Chronograph Watch scenes.
- Publish the code under Apache 2.0 with a NOTICE file crediting Anton Dziuin.
