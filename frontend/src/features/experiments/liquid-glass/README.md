# Liquid glass

Demo for the liquid glass UI kit in `src/shared/lib/liquid-glass` (engine) and `src/shared/ui/LiquidGlass` (Astro components).

- Live DOM backdrops are painted into a `<canvas content="drawable">` with `drawElementImage` and refracted in WebGL2.
- Canvas, video and image backdrops are sampled straight into WebGL2 in every browser.
- Without either, glass falls back to CSS `backdrop-filter` frost.

Renderer switch: `?lg=webgl` (no HTML-in-canvas) and `?lg=frost` (no WebGL).

The lens profile follows the bezel refraction idea described by Kube (https://kube.io/blog/liquid-glass-css-svg/) and used by Glisse (https://github.com/0kzh/glisse, MIT). No Glisse code is copied.
