---
typerion: 1
title: "Web graphics"
summary: "Four ways to draw in a browser: Canvas 2D, SVG, PixiJS, and three.js."
preview: "three"
---

<!-- cell intro -->
Draw a signal-driven ring with Canvas 2D, SVG, PixiJS or three.js.
These examples assume you know TypeScript, HTML and CSS, plus the drawing API you want to use.

## A shared signal

Move **Level** to compare how the four rings respond.
Each drawing imports the same slider from this cell and reads its current percentage with `level.get()`.

```ts {#level read="code output"}
import {slider} from 'typerion:input';

/** The one value every ring below is filled to. */
export const level = slider({label: 'Level', min: 0, max: 100, value: 64, step: 1, unit: '%'});
```

<!-- cell canvas-drawing -->
## Canvas 2D

`canvas` redraws when a signal read inside its callback changes.
Typerion supplies the drawing dimensions and theme colors, clears the canvas and handles pixel density.
This callback paints the faint track first, then the filled arc.

Open the **HTML** tab to see the view shell's `<canvas data-view>`, and **CSS** to see its sizing.
Copy those with the TypeScript when you reuse the example.

```ts {#canvas read="code output"}
import {canvas, caption} from 'typerion:view';
import {level} from 'cell:level';

const TRACK_WIDTH = 32;
const TRACK_ALPHA = 0.15;
const START = -Math.PI / 2;

// The host keeps the canvas sharp and clears it, and draws again when the slider moves or the theme flips.
canvas(({context, width, height, color}) => {
  const radius = Math.min(width, height) / 2 - TRACK_WIDTH;
  context.lineWidth = TRACK_WIDTH;
  context.strokeStyle = color('blue');
  context.globalAlpha = TRACK_ALPHA;
  context.beginPath();
  context.arc(width / 2, height / 2, radius, 0, Math.PI * 2);
  context.stroke();
  context.globalAlpha = 1;
  context.beginPath();
  context.arc(width / 2, height / 2, radius, START, START + (level.get() / 100) * Math.PI * 2);
  context.stroke();
});

caption('Canvas 2D, the browser\'s own: a drawing of pixels, made again whenever the slider moves.');
```

```html {for=canvas}
<canvas data-view width="320" height="320"></canvas>
```

```css {for=canvas}
canvas {
  display: block;
  width: 100%;
  max-width: 240px;
  aspect-ratio: 1;
  margin-inline: auto;
}
```

<!-- cell svg-drawing -->
## SVG

Create the circles once in the view shell's `<div data-view>`, then update the filled circle's `stroke-dasharray` inside an `effect`.
`pathLength="100"` lets the dash length use the slider's percentage directly.
The shell's CSS sets the stroke color and width.

```ts {#svg read="code output"}
import {effect} from 'typerion:signal';
import {caption, view} from 'typerion:view';
import {level} from 'cell:level';

// The ring is two circles in markup, colored and sized by the shell's CSS.
view.innerHTML = `<svg viewBox="0 0 320 320" data-ink="orange" role="img" aria-label="A ring filled to the level">
  <circle class="track" cx="160" cy="160" r="128" />
  <circle class="fill" cx="160" cy="160" r="128" pathLength="100" transform="rotate(-90 160 160)" />
</svg>`;
const fill = view.querySelector('.fill');

// Following the slider is setting one attribute: a dash as long as the level, on a circle 100 long.
effect(() => {
  fill?.setAttribute('stroke-dasharray', `${level.get()} 100`);
});

caption('SVG, the browser\'s own: two circles in markup, colored by CSS, and the slider sets one attribute.');
```

```html {for=svg}
<div data-view></div>
```

```css {for=svg}
svg {
  display: block;
  width: 100%;
  max-width: 240px;
  aspect-ratio: 1;
  margin-inline: auto;
}
circle {
  fill: none;
  stroke: currentColor;
  stroke-width: 32;
}
.track {
  stroke-opacity: 0.15;
}
```

<!-- cell pixi-drawing -->
## PixiJS

Import `pixi.js` by name; Typerion loads the npm package.
PixiJS creates its own canvas, so this cell uses `size` to resize it and `theme` to refresh its color.
The `effect` tracks those signals along with `level`, then calls `app.render()` after drawing the ring.

`autoStart: false` keeps PixiJS's animation loop stopped between changes.
The cleanup returned by the first `effect` destroys the application when the cell runs again.

```ts {#pixi read="code output"}
import {Application, Graphics} from 'pixi.js';
import {effect} from 'typerion:signal';
import {caption, size, theme, view} from 'typerion:view';
import {level} from 'cell:level';

const TRACK_FRACTION = 0.1;
const TRACK_ALPHA = 0.15;
const START = -Math.PI / 2;

// PixiJS draws with the graphics card. It starts stopped, so it draws when the slider moves, not
// sixty times a second.
const app = new Application();
await app.init({
  antialias: true,
  autoStart: false,
  backgroundAlpha: 0,
  preference: 'webgl',
  resolution: Math.min(window.devicePixelRatio, 2),
  autoDensity: true
});
view.append(app.canvas);
effect(() => () => app.destroy(true));

const ring = new Graphics();
app.stage.addChild(ring);

// Read the theme color again when `theme` changes.
view.dataset.ink = 'green';
effect(() => {
  theme.get();
  const ink = getComputedStyle(view).color;
  const {width} = size.get();
  const trackWidth = width * TRACK_FRACTION;
  const radius = width / 2 - trackWidth;
  const center = width / 2;
  app.renderer.resize(width, width);
  // An arc joins on from wherever the pen last stopped, so the pen moves to its start first.
  ring
    .clear()
    .circle(center, center, radius)
    .stroke({width: trackWidth, color: ink, alpha: TRACK_ALPHA})
    .moveTo(center, center - radius)
    .arc(center, center, radius, START, START + (level.get() / 100) * Math.PI * 2)
    .stroke({width: trackWidth, color: ink});
  app.render();
});

caption('PixiJS: shapes in 2D on the graphics card, drawn again when the slider moves.');
```

```html {for=pixi}
<div data-view></div>
```

```css {for=pixi}
div {
  display: block;
  width: 100%;
  max-width: 240px;
  aspect-ratio: 1;
  margin-inline: auto;
}
canvas {
  display: block;
  width: 100%;
  height: 100%;
}
```

<!-- cell three-drawing -->
## three.js

The same `size` and `theme` signals feed a 3D scene with a camera and lights.
Its `effect` rebuilds the filled arc and renders the scene when the slider changes.
Drag the ring to turn it, then scroll over it to zoom: `ArcballControls` renders again when the camera moves.

```ts {#three read="code output"}
import * as THREE from 'three';
import {ArcballControls} from 'three/addons/controls/ArcballControls.js';
import {effect} from 'typerion:signal';
import {caption, size, theme, view} from 'typerion:view';
import {level} from 'cell:level';

const RADIUS = 1;
const TUBE = 0.2;
const FIELD_OF_VIEW = 35;
// The ring opens a little wider than the flat rings above, which are 216 pixels across, but never
// wider than this share of the view's height, so it fits a phone's shorter view.
const OPENING_WIDTH_PX = 240;
const MAX_HEIGHT_SHARE = 0.8;
const TRACK_OPACITY = 0.15;
// Tipped back, so the ring reads as a solid and not a flat circle.
const TILT = -0.6;

const renderer = new THREE.WebGLRenderer({antialias: true, alpha: true});
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
view.append(renderer.domElement);
effect(() => () => renderer.dispose());

const track = new THREE.Mesh(
  new THREE.TorusGeometry(RADIUS, TUBE, 24, 96),
  new THREE.MeshStandardMaterial({transparent: true, opacity: TRACK_OPACITY})
);
const fill = new THREE.Mesh(new THREE.TorusGeometry(RADIUS, TUBE, 24, 96), new THREE.MeshStandardMaterial());
// A torus's arc starts on the right and runs counterclockwise. Turned a quarter and seen from behind, it
// starts at the top and runs clockwise, like the rings above.
const ring = new THREE.Group().add(track, fill);
ring.rotation.set(TILT, Math.PI, Math.PI / 2);

const light = new THREE.DirectionalLight('white', 2.5);
light.position.set(2, 3, 4);
const scene = new THREE.Scene().add(ring, light, new THREE.AmbientLight('white', 1));
// The camera stands back as far as puts the ring at its opening width in the view's height. It is
// placed once, since the controls take their measure of the scene from it.
const camera = new THREE.PerspectiveCamera(FIELD_OF_VIEW, 16 / 9, 0.1, 100);
const halfView = Math.tan(THREE.MathUtils.degToRad(FIELD_OF_VIEW / 2));
const openingHeight = size.get().height || OPENING_WIDTH_PX;
const openingWidth = Math.min(OPENING_WIDTH_PX, openingHeight * MAX_HEIGHT_SHARE);
camera.position.set(0, 0, ((RADIUS + TUBE) * openingHeight) / (openingWidth * halfView));
// Drag to turn the ring any way at all, and pinch or scroll to bring it closer.
const controls = new ArcballControls(camera, renderer.domElement, scene);
controls.setGizmosVisible(false);
controls.addEventListener('change', () => renderer.render(scene, camera));
effect(() => () => controls.dispose());

// The ring takes an ink, read off the view, which wears it, each time the theme flips.
view.dataset.ink = 'violet';
effect(() => {
  theme.get();
  const ink = getComputedStyle(view).color;
  track.material.color.set(ink);
  fill.material.color.set(ink);
  fill.geometry.dispose();
  fill.geometry = new THREE.TorusGeometry(RADIUS, TUBE, 24, 96, (Math.max(level.get(), 0.5) / 100) * Math.PI * 2);
  const {width, height} = size.get();
  renderer.setSize(width, height, false);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  renderer.render(scene, camera);
});

caption('three.js: a scene in 3D, with a camera and lights, drawn on the graphics card. Drag to turn it.');
```

```html {for=three}
<div data-view></div>
```

```css {for=three}
div {
  aspect-ratio: 16 / 9;
  touch-action: none;
}
canvas {
  display: block;
  width: 100%;
  height: 100%;
  cursor: grab;
}
canvas:active {
  cursor: grabbing;
}
```

<!-- cell choosing -->
## Change a drawing

In edit mode, change `TRACK_ALPHA` in the Canvas 2D cell from `0.15` to `0.3` and run that cell.
Only the blue ring's faint track becomes darker. Move **Level** again to check that all four drawings still follow it.

```toml {.lock}
[npm]
"pixi.js" = "8.22.0"
three = "0.186.1"
```
