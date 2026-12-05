Paste this markup into the repository root README:

```html
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/logo/orni-logo-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="assets/logo/orni-logo-light.svg">
  <img src="assets/logo/orni-logo-light.svg" alt="Orni - a geometric four-winged dragonfly beside the lowercase orni wordmark" width="480" height="160">
</picture>
```

The chosen Skimmer mark has four faceted wings and a slender diagonal body. Open channels keep the wings distinct at favicon sizes; the rising body gives it a sense of flight. The lowercase wordmark is drawn entirely as paths, with no font dependency.

SVG lockups have transparent backgrounds. PNG previews use GitHub light (`#ffffff`) and dark (`#0d1117`) backgrounds. The standalone mark uses copper (`#c46432`) for visibility on both; lockups use deep copper (`#b7552a`) on light and sand (`#e8a775`) on dark. The monochrome SVG uses `currentColor`; inline it to inherit a surrounding text color.

`concepts/contact-sheet.png` compares the explored silhouettes at large size and at actual 16/32 px. `concepts/final-proof.png` shows the final lockups, native-size favicons, magnified favicon pixels, and monochrome marks on both backgrounds.
