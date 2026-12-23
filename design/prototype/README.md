# Prototypes

Four static pages that use only `src/web/design/` (CSS and `fx.js`) and `public/brand/`. The app does not import this folder.

```sh
node design/prototype/tools/build-prototype.mjs   # writes home, report, plans, text (.html); the name comes from src/brand.ts
python3 -m http.server 4173                       # from the repository root
# open http://localhost:4173/design/prototype/
```

Open them through a server, not as files: the motion script is an ES module, and browsers do not load those from `file://`.

| Tool | What it does |
| --- | --- |
| `tools/build-prototype.mjs` | Writes the four pages. All shops, prices and numbers in them are invented. |
| `tools/make-assets.mjs` | Draws `assets/shop.html` to `public/brand/shop-phone.jpg`, and makes the icons, the manifest and the 1200 × 630 share picture. Run it again after a rename. |
| `tools/contrast.mjs` | Measures every colour pair in the system, and how far apart the chart colours stay with colour blindness. |
| `tools/proof.mjs [folder]` | Screenshots at 390 and 1360 px, axe on every page (light and dark, every report tab), sideways scroll at 320 px, file weights. Exits 1 if anything is wrong. |
