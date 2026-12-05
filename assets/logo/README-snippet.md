Paste this markup into the repository root README:

```html
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/logo/spice-logo-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="assets/logo/spice-logo-light.svg">
  <img src="assets/logo/spice-logo-light.svg" alt="Spice - a cinnamon-scroll S shedding grains of spice, beside the lowercase spice wordmark" width="480">
</picture>
```

The mark is a cinnamon scroll: a cinnamon quill seen end-on, two curls joined through the middle, which reads as an S. It is one continuous stroke (13 units wide) of four circular arcs, so it has no seams and no fill rule. The lower bowl is slightly larger than the upper one, as in a type designer's S, so the letter does not look top-heavy; the ink is centred on x = 64 in a 128-unit box. The wordmark is lowercase, geometric and drawn as 10-unit strokes, with no font dependency. The i's tittle is a grain of spice, a diamond in two blues ("blue within blue"), the only cool color in the brand.

The mark has two treatments:

- **Flat** (`spice-mark.svg`, `spice-mark-mono.svg`, the favicons): one copper (`#c46432`) stroke, for small sizes. The SVGs crop to a 112-unit square around the ink. At 16 px the full stroke closes the curls' counters, so `favicon-16.png` uses an 11-unit stroke; the 32 px raster and the SVG keep 13. Inline `spice-mark-mono.svg` to inherit a surrounding text color through `currentColor`.
- **Melange** (the lockups): a rust-to-copper gradient on light, copper-to-amber with a soft glow on dark, and seven grains lifting off the lower curl and drifting up into the gap before the wordmark, shrinking and fading. The grains disappear below about 64 px, so use the flat mark there.

The lockups are 560 x 200 with the ink centred both ways (the grains sit in the gap, so they do not count). The scroll's middle sits on the wordmark's x-height middle. SVG backgrounds are transparent. PNG previews are 1680 x 600, on GitHub light (`#ffffff`) and dark (`#0d1117`) backgrounds.

On the docs site (`site/src/components/mark.tsx`) the mark is the flat scroll in the text color with a view box that hugs the ink; hovering it sheds three grains off the lower curl. Beside the wordmark, the mark is 0.9 times the wordmark's height, which reproduces the lockup's proportions.

`concepts/spice/` holds the exploration: `directions.png` (star anise, cinnamon scroll and grain flow, with the first wordmark), `treatments.png` (flat and melange scrolls and a spice-blow alternative), `image-exploration.jpg` (image-model mood studies of the melange treatment, references only) and `final-proof.png` (the shipped marks, favicons at native size and magnified, the lockups, and the docs nav at rest and mid-hover). `concepts/orni/` keeps the ornithopter marks from before the rename.
