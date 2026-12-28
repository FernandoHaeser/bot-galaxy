# Intro hands license and attribution

`intro-hands.json` is an ASCII rendering of a detail of a public-domain artwork. It is bundled into the cosmic prototype intro.

| Field | Value |
| --- | --- |
| Work | "The Creation of Adam" (detail), Sistine Chapel ceiling fresco, c. 1508-1512 |
| Author | Michelangelo Buonarroti (1475-1564) |
| Source record | https://commons.wikimedia.org/wiki/File:Michelangelo_-_Creation_of_Adam_(cropped).jpg |
| Source file | https://upload.wikimedia.org/wikipedia/commons/5/5b/Michelangelo_-_Creation_of_Adam_%28cropped%29.jpg (3524 x 1599 px, ~2.1 MB) |
| License | Public domain: the author died more than 100 years ago, and Wikimedia Commons applies the PD-Art policy (faithful reproductions of two-dimensional public-domain works carry no new copyright) |
| Attribution | Not required. Credit given here anyway. |

## Processing

`prototype/tools/build-hands-ascii.mjs` produces `assets/intro-hands.json` from the source file:

- crops the 1260 x 360 px region around the two hands (offset x 640, y 540);
- keeps only skin-colored pixels inside a hand-drawn polygon per arm (removes the parchment background, Adam's knee and God's red cloak), then smooths the mask;
- splits the picture at the gap between the fingertips into a left layer (Adam) and a right layer (God), so the layers can slide independently;
- samples each cell of a 200-column grid for mean luminance, stretches contrast (4th to 98.5th percentile), and maps it to the character ramp ` .:-=+*#%@`;
- stores the rows as text together with the fingertip positions in grid units.

Regenerate with:

```
node prototype/tools/build-hands-ascii.mjs <creation-of-adam.jpg> assets/intro-hands.json
```

The original image is not stored in this repository. It requires macOS (`sips`) to crop and convert.
