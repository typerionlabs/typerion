---
typerion: 1
title: "JavaScript packages"
summary: "Five kinds of JavaScript library a cell can import, from a 3D renderer to one with no types."
---

<!-- cell intro -->
Import browser-compatible npm packages directly into TypeScript cells, with no install command.
These examples assume you know TypeScript's `import` and `export` syntax.

## An import and a function call

`hash-wasm` computes a SHA-256 digest using WebAssembly in the sandbox. A cell can `await` the result
and export it like any other value. Choose **Edit a copy**, change `'typerion'` to `'hello'`, and run
the cell to see a different digest.

```ts {#digest read="code output"}
import {sha256} from 'hash-wasm';

export const digest = await sha256('typerion');
```

<!-- cell cube-intro -->
## A package with a view

`three` draws a 3D scene, and `ArcballControls` comes from the package's `addons` subpath. Drag the
cube to turn it.

The HTML tab supplies `<div data-view>`, which the code reads as `view` from `typerion:view`. The
package draws inside that element, with the CSS tab setting its shape.

```ts {#cube read="code output"}
import * as THREE from 'three';
import {ArcballControls} from 'three/addons/controls/ArcballControls.js';
import {effect} from 'typerion:signal';
import {caption, size, view} from 'typerion:view';

// three draws on a WebGL canvas of its own, in the view's element, at the size the view has.
const renderer = new THREE.WebGLRenderer({antialias: true, alpha: true});
// Sharp on a dense screen, capped at two device pixels per CSS pixel as the host's own canvases are.
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
view.append(renderer.domElement);

// The cube takes an ink, resolved for the page's theme from an element that wears it.
view.dataset.ink = 'blue';
const ink = new THREE.Color(getComputedStyle(view).color);
const cube = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({color: ink}));
const light = new THREE.DirectionalLight('white', 2.5);
light.position.set(2, 3, 4);
const scene = new THREE.Scene().add(cube, light, new THREE.AmbientLight('white', 1));

const camera = new THREE.PerspectiveCamera(45, 16 / 9, 0.1, 100);
camera.position.set(2.2, 1.6, 2.6);
// A subpath import, with its own types: drag to turn the cube any way at all.
const controls = new ArcballControls(camera, renderer.domElement, scene);
controls.setGizmosVisible(false);
controls.addEventListener('change', () => renderer.render(scene, camera));

effect(() => {
  const {width, height} = size.get();
  renderer.setSize(width, height, false);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  renderer.render(scene, camera);
});
// An effect that reads nothing runs once, and its cleanup runs when the cell does again.
effect(() => () => {
  controls.dispose();
  renderer.dispose();
});

caption('A cube drawn by three, with its arcball controls. Drag to turn it.');
```

```html {for=cube}
<div data-view></div>
```

```css {for=cube}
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

<!-- cell axis-intro -->
## A package with a control

`d3` draws an SVG axis inside the view. Move **Decades** to change its upper limit: at 3, the axis runs
from 1 to 1,000. The `effect` reads the slider's signal and redraws the axis when it changes.

```ts {#axis read="code output"}
import {axisBottom, scaleLog, select} from 'd3';
import {slider} from 'typerion:input';
import {effect} from 'typerion:signal';
import {caption, size, view} from 'typerion:view';

export const decades = slider({label: 'Decades', min: 1, max: 6, value: 3, step: 1});

// d3 builds SVG inside the view's element, at the width the view has.
effect(() => {
  const {width} = size.get();
  const scale = scaleLog()
    .domain([1, 10 ** decades.get()])
    .range([12, width - 12]);
  select(view).selectAll('*').remove();
  select(view).append('g').attr('transform', 'translate(0 8)').call(axisBottom(scale).ticks(decades.get(), '~s'));
});

caption('A logarithmic axis from d3, one tick label for each decade.');
```

```html {for=axis}
<svg data-view height="44"></svg>
```

```css {for=axis}
svg {
  display: block;
  width: 100%;
}
```

<!-- cell badge-intro -->
## A package that writes CSS

`goober` returns a class name for the CSS in `css`. Applying that class to a span gives the badge its
rounded border. The HTML tab supplies the paragraph that holds it, and the CSS tab centers it.

```ts {#badge read="code output"}
import {css} from 'goober';
import {view} from 'typerion:view';

// goober writes its rules into a stylesheet of its own, and the class it returns applies them.
const pill = css`
  display: inline-block;
  padding: 0.4rem 1rem;
  border: 2px solid currentColor;
  border-radius: 999px;
`;

const badge = document.createElement('span');
badge.className = pill;
badge.dataset.ink = 'green';
badge.textContent = 'styled by goober';
view.append(badge);
```

```html {for=badge}
<p data-view></p>
```

```css {for=badge}
p {
  margin: 0;
  text-align: center;
}
```

<!-- cell sound-intro -->
## A package without types

`jsfxr` generates sound parameters in `coin`; this cell does not play audio. Its import has a warning
because the checker cannot find type declarations. The cell still runs, but the checker treats the
package's values as `any` and cannot catch mistakes in how you use them.

```ts {#sound read="code output"}
import {sfxr} from 'jsfxr';

export const coin = sfxr.generate('pickupCoin');
```

<!-- cell rules -->
## Version pins and types

Typerion fetches npm packages from esm.sh and records their exact versions in the notebook's lock.
In edit mode, open **Dependencies** to see the pins for these examples.

The editor loads declarations from the package or its types package, including declarations for
subpaths such as `three/addons/controls/ArcballControls.js`. When neither supplies types, it shows the
warning demonstrated by `jsfxr`.

```toml {.lock}
[npm]
d3 = "7.9.0"
goober = "2.1.19"
hash-wasm = "4.12.0"
jsfxr = "1.4.1"
three = "0.186.1"
```
