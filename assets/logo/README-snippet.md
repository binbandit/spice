Paste this markup into the repository root README:

```html
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/logo/orni-logo-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="assets/logo/orni-logo-light.svg">
  <img src="assets/logo/orni-logo-light.svg" alt="Orni - a four-winged ornithopter with a canopy cutout beside the lowercase orni wordmark" width="480">
</picture>
```

Keel Pod is a top-down ornithopter: a slender cockpit pod, four long blade wings, and a pointed tail. The front and rear pairs have different sweeps to suggest the flap. Its single connected silhouette stays recognizable at 16 px; the slanted canopy cutout is the signature detail. A centered upright diamond forms the wordmark's i tittle, echoing the canopy's four-corner geometry. The mark has one continuous symmetric outline, with straight, matched wing-root joins and a slimmer cockpit pod. All lettering is custom vector paths, with no font dependency.

The lockups have equal 40-unit margins on all four sides in a 560 x 200 viewBox. SVG backgrounds are transparent. PNG previews are 1680 x 600, with GitHub light (`#ffffff`) and dark (`#0d1117`) backgrounds. The standalone mark uses copper (`#c46432`); the lockups use deep copper (`#b7552a`) on light and sand (`#e8a775`) on dark. Inline `orni-mark-mono.svg` to inherit a surrounding text color through `currentColor`.

`concepts/contact-sheet.png` compares three new directions at 16, 32, 128, and 512 px on light and dark backgrounds. `concepts/final-proof.png` shows the refined design, native-size favicons, magnified favicon pixels, and the balanced lockups. Earlier rounds are preserved in `concepts/round-1/` and `concepts/round-2/`. `concepts/polish-comparison.png` compares the original pod with the two slimmer outlines at native 16/32/128 px and with enlarged 32 px pixels.
