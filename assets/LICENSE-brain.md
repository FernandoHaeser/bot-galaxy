# Brain mesh license and attribution

`brain.glb` is a derivative of a third-party 3D model and is bundled under its original license.

| Field | Value |
| --- | --- |
| Title | Brain Model |
| Author | Nevit Dilmen |
| Source | https://3d.nih.gov/entries/3DPX-002739 (NIH 3D, entry 3DPX-002739) |
| Original file | `brain_mri_nevit_dilmen-nih3d.glb` (NIH 3D file id 868578, ~21 MB, ~250k triangles, derived from a brain MRI) |
| License | Creative Commons Attribution 4.0 International (CC BY 4.0) |
| License text | https://creativecommons.org/licenses/by/4.0/ |

## Attribution

Brain model by Nevit Dilmen, via NIH 3D (https://3d.nih.gov/entries/3DPX-002739), licensed under CC BY 4.0. Modified: see below.

## Modifications

`prototype/tools/build-brain-asset.mjs` produces `assets/brain.glb` from the original:

- vertices welded and the mesh decimated by vertex clustering to about 114k triangles;
- rotated, scaled to a 2.6 unit length and recentered to the app coordinate system (x lateral, y up, z anterior);
- a per-vertex `_CURVATURE` attribute (uint8, normalized) computed at full resolution before decimation, used to tell gyri crests from sulci.

Regenerate with:

```
node prototype/tools/build-brain-asset.mjs <original.glb> assets/brain.glb 1.7
```

The original file is not stored in this repository. Download it from the NIH 3D page above.
