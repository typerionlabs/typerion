---
typerion: 1
title: "Web graphics"
summary: "Compare how four drawing APIs update a ring from one shared value."
preview: "three"
---

<!-- cell intro -->
Draw a ring that follows a shared value with Canvas 2D, SVG, PixiJS or three.js.
These examples assume you know TypeScript, HTML and CSS, plus the drawing API you want to use.
Move **Level** to change the filled percentage in all four rings.

## A shared signal

Each drawing imports the `level` signal from this cell and reads its current percentage with `level.get()`.
Start with Canvas 2D for a drawing callback, or SVG to update shapes in the document.
The PixiJS and three.js examples show how to connect a package's renderer to the same signal.

```ts {#level read="code output"}
import {slider} from 'typerion:input';

export const level = slider({label: 'Level', min: 0, max: 100, value: 64, step: 1, unit: '%'});
```

<!-- cell canvas-drawing -->
## Canvas 2D

`canvas` calls your drawing function again when a signal read inside it changes.
Typerion supplies the drawing dimensions and theme colors, clears the canvas and handles pixel density.
The callback paints the faint track first, then the filled arc.

The view shell is the HTML and CSS attached to a code cell.
Open **HTML** to see its `<canvas data-view>` element, then **CSS** to see its sizing.
Copy the HTML and CSS with the TypeScript when you reuse the example.

```ts {#canvas read="code output"}
import {canvas, caption} from 'typerion:view';
import {level} from 'cell:level';

const TRACK_WIDTH = 32;
const TRACK_ALPHA = 0.15;
const START = -Math.PI / 2;

// Keep `level.get()` inside the callback so a change redraws without running the whole cell.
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

caption('Canvas 2D redraws the track and filled arc when Level changes.');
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

`view` is the view shell's element marked with `data-view`, here a `<div>`.
Create two circles inside it once, then use an `effect` to update the filled circle's `stroke-dasharray`.
The `effect` runs again when `level` changes.

`pathLength="100"` lets the dash length use the percentage directly.
The view shell's CSS sets the stroke color and width.

```ts {#svg read="code output"}
import {effect} from 'typerion:signal';
import {caption, view} from 'typerion:view';
import {level} from 'cell:level';

view.innerHTML = `<svg viewBox="0 0 320 320" data-ink="orange" role="img" aria-label="A ring filled to the level">
  <circle class="track" cx="160" cy="160" r="128" />
  <circle class="fill" cx="160" cy="160" r="128" pathLength="100" transform="rotate(-90 160 160)" />
</svg>`;
const fill = view.querySelector('.fill');

effect(() => {
  fill?.setAttribute('stroke-dasharray', `${level.get()} 100`);
});

caption('SVG keeps both circles and changes the filled circle\'s dash length when Level changes.');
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

Import `pixi.js` by name to load the npm package.
Append the canvas PixiJS creates to `view`.
The `size` signal supplies its dimensions, and `theme` tells the drawing when to read its color again.

An `effect` tracks these signals along with `level`, redraws the ring and calls `app.render()`.
`autoStart: false` stops the animation loop, so the ring renders only when needed.
The first `effect` returns a cleanup function that destroys the application when the cell runs again.

```ts {#pixi read="code output"}
import {Application, Graphics} from 'pixi.js';
import {effect} from 'typerion:signal';
import {caption, size, theme, view} from 'typerion:view';
import {level} from 'cell:level';

const TRACK_FRACTION = 0.1;
const TRACK_ALPHA = 0.15;
const START = -Math.PI / 2;

// Render on changes instead of keeping an animation loop running.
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

// Read the CSS color inside the effect so theme changes refresh it.
view.dataset.ink = 'green';
effect(() => {
  theme.get();
  const ink = getComputedStyle(view).color;
  const {width} = size.get();
  const trackWidth = width * TRACK_FRACTION;
  const radius = width / 2 - trackWidth;
  const center = width / 2;
  app.renderer.resize(width, width);
  // Move to the arc's start to avoid joining it to the track.
  ring
    .clear()
    .circle(center, center, radius)
    .stroke({width: trackWidth, color: ink, alpha: TRACK_ALPHA})
    .moveTo(center, center - radius)
    .arc(center, center, radius, START, START + (level.get() / 100) * Math.PI * 2)
    .stroke({width: trackWidth, color: ink});
  app.render();
});

caption('PixiJS redraws the ring and renders its canvas when Level, size or theme changes.');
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

The same `level`, `size` and `theme` signals update a 3D scene with a camera and lights.
An `effect` rebuilds the filled arc and renders the scene when any of those signals changes.
Drag the ring to turn it, then scroll over it to zoom.
`ArcballControls` renders the scene again when the camera moves.

```ts {#three read="code output"}
import * as THREE from 'three';
import {ArcballControls} from 'three/addons/controls/ArcballControls.js';
import {effect} from 'typerion:signal';
import {caption, size, theme, view} from 'typerion:view';
import {level} from 'cell:level';

const RADIUS = 1;
const TUBE = 0.2;
const FIELD_OF_VIEW = 35;
// Limit the opening width by the view's height so the ring fits on shorter screens.
const OPENING_WIDTH_PX = 240;
const MAX_HEIGHT_SHARE = 0.8;
const TRACK_OPACITY = 0.15;
// Tilt the ring so its depth is visible.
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
// Rotate the torus so its arc starts at the top and runs clockwise, like the flat rings.
const ring = new THREE.Group().add(track, fill);
ring.rotation.set(TILT, Math.PI, Math.PI / 2);

const light = new THREE.DirectionalLight('white', 2.5);
light.position.set(2, 3, 4);
const scene = new THREE.Scene().add(ring, light, new THREE.AmbientLight('white', 1));
// Set the initial camera distance once because the controls use it as their reference.
const camera = new THREE.PerspectiveCamera(FIELD_OF_VIEW, 16 / 9, 0.1, 100);
const halfView = Math.tan(THREE.MathUtils.degToRad(FIELD_OF_VIEW / 2));
const openingHeight = size.get().height || OPENING_WIDTH_PX;
const openingWidth = Math.min(OPENING_WIDTH_PX, openingHeight * MAX_HEIGHT_SHARE);
camera.position.set(0, 0, ((RADIUS + TUBE) * openingHeight) / (openingWidth * halfView));
// Camera controls render on interaction without an animation loop.
const controls = new ArcballControls(camera, renderer.domElement, scene);
controls.setGizmosVisible(false);
controls.addEventListener('change', () => renderer.render(scene, camera));
effect(() => () => controls.dispose());

// Read the CSS color inside the effect so theme changes refresh it.
view.dataset.ink = 'violet';
effect(() => {
  theme.get();
  const ink = getComputedStyle(view).color;
  track.material.color.set(ink);
  fill.material.color.set(ink);
  fill.geometry.dispose();
  fill.geometry = new THREE.TorusGeometry(RADIUS, TUBE, 24, 96, (level.get() / 100) * Math.PI * 2);
  const {width, height} = size.get();
  renderer.setSize(width, height, false);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  renderer.render(scene, camera);
});

caption('three.js rebuilds the filled arc when Level changes. Drag to rotate the ring or scroll to zoom.');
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
## Try a change

Choose **Edit a copy** to enter Edit mode.
In the Canvas 2D cell, change `TRACK_ALPHA` from `0.15` to `0.3` and run that cell.
Only the blue ring's faint track becomes darker.
Move **Level** again to check that all four drawings still follow it.

## Limits

Canvas 2D and SVG need no imported drawing package.
PixiJS and three.js use WebGL in these examples, so they need a browser with WebGL available.
These examples handle canvas sizing and renderer cleanup explicitly rather than using the `canvas` helper.

```toml {.lock}
[npm]
"pixi.js" = "8.22.0"
three = "0.186.1"
```
