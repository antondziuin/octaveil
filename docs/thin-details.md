# Thin details and cutout depth

The gallery enables `createViewer(canvas, url, { thinDetails: true })` on the
Abrams and Cessna. This is opt-in for other assets. It needs no new file format.
The client scans the primary depth once on load for ridges one or two samples
wide. It reconstructs those samples in the same coordinate frame as the
regular grid. Each entry stores a normalized position and an atlas address
in ten bytes. One depth-tested point draw adds them to the first projection.
A small depth bias favors continuous surfaces. The player falls back to its
ordinary path if more than 200,000 samples would be required.
`viewer.detailStats` reports the sample count and buffer bytes, or null.

A separate baker change addresses textures that represent holes. A glTF
BLEND material can have color but no depth writes, so even opaque texels
were missing from the depth field. For eligible standard materials the
baker samples the base texture alpha. If at least 90% of samples are near
zero or one, with at least 2% at each extreme, it enables alpha testing and
depth writes for both passes. Genuine transmission, opacity factors below
one and separate alpha maps are excluded. This is a heuristic. Review
mixed transparency assets and prefer explicit MASK materials when authoring.
Rebake affected models once. Only the tank was rebaked here.

## Measurements against 5581c98

The reference is the original GLB, rendered in the same studio. Two
reference renders per part isolate the part by hiding its triangles on
the second draw with the camera and framing held fixed. The tank uses the
track material and both antenna assemblies. The plane uses both wing struts.
A pixel enters the part mask when the sum of the absolute RGB differences
exceeds or equals 60 after compositing over gray 237. Coverage counts
nonzero impostor alpha where the isolated part has empty background behind
it. It is a silhouette metric. It cannot by itself detect inaccurate color,
excess thickness or a missing part projected over the body.

72 poses per model, 640 × 640, zoom 1.01, yaw every 15 degrees. Pitch in
radians was 0, 0.27 and −0.35 for the tank, 0, 0.27 and 0.5 for the plane.
RGB error is the mean absolute difference over all selected part pixels,
including those projected over the body, on the 0–255 scale.

| Part | Coverage before | Coverage after | RGB error before | RGB error after |
| --- | ---: | ---: | ---: | ---: |
| Antennas | 17.7% | 98.7% | 66.89 | 28.87 |
| Tracks | 0.2% | 93.3% | 99.77 | 27.14 |
| Wing struts | 70.0% | 99.2% | 25.13 | 16.40 |

Changing only the cutout handling recovered 90.8% track coverage.
The extra draw raises this to 93.3%. Whole-frame RGB error decreased
from 3.414 to 2.094 on the tank and 0.712 to 0.704 on the plane. The
average number of excess pixels beyond the reference silhouette increased
from 73 to 159 for the tank and 22 to 78 for the plane. These counts
include partially transparent pixels. Fine lines can still shimmer or
look slightly thicker at some angles.

A second sample of 36 offset views at 1152 × 1152 gave 96.4%, 94.9%
and 99.5% coverage respectively. In a separate 360-step orbit at 640 × 640
with yaw in one-degree steps and pitch 0.08 + 0.35 sin(2 yaw), minimum
per-frame coverage was 90.1%, 85.1% and 96.6% respectively across frames
with at least 20 reference pixels against empty background. This compares
each part group as a whole, so a gap in one wire can still occur.

## Cost

| Model | Baked payload in bytes | Additional GPU data | Mean ms per draw |
| --- | ---: | ---: | ---: |
| Abrams | 4,183,109 → 4,342,785 | 395,034 B | 0.382 → 0.410 |
| Cessna | 3,131,160 → 3,131,160 | 123,030 B | 0.355 → 0.379 |

The tank's additional data includes 98,304 bytes of extra paged depth.
Both assets still fit Sparse 20. The texture and buffer counts exclude
driver overhead. The player also spends CPU time scanning depth on load.
Timing uses Chrome on an RTX 5080, WebGL 2, 1280 × 720, 32 warmup frames,
10 alternating batches of 144 orbit draws per variant, synchronizing once
per batch via readPixels. This measures throughput, not display FPS or
input latency. The averages are specific to this machine.
