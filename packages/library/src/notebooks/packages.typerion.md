---
typerion: 1
title: "JavaScript packages"
summary: "Load npm packages in TypeScript cells, use their results, and distinguish missing types from browser incompatibility."
---

<!-- cell intro -->
Import browser-compatible npm packages into TypeScript cells without an install command.
Choose **Edit a copy** to change and run any cell below.

## Load a package

`hash-wasm` computes the digest using WebAssembly. The `digest` cell waits for the result with `await`
and exports it as a string. Change `'typerion'` to `'hello'` and run the cell again to see a different digest.

```ts {#digest read="code output"}
import {sha256} from 'hash-wasm';

export const digest = await sha256('typerion');
```

<!-- cell cube-intro -->
## Draw with a package

Here, `three` draws a 3D cube.
Drag the cube to turn it with `ArcballControls`, imported from the package's `addons` subpath.

`view` is the `<div data-view>` in the cell's **HTML** tab. The code puts the renderer's canvas inside it.

```ts {#cube read="code output"}
import * as THREE from 'three';
import {ArcballControls} from 'three/addons/controls/ArcballControls.js';
import {effect} from 'typerion:signal';
import {caption, size, view} from 'typerion:view';

const renderer = new THREE.WebGLRenderer({antialias: true, alpha: true});
view.append(renderer.domElement);

// Read the theme's blue from the view shell so the cube matches the page.
view.dataset.ink = 'blue';
const ink = new THREE.Color(getComputedStyle(view).color);
const cube = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({color: ink}));
const light = new THREE.DirectionalLight('white', 2.5);
light.position.set(2, 3, 4);
const scene = new THREE.Scene().add(cube, light, new THREE.AmbientLight('white', 1));

const camera = new THREE.PerspectiveCamera(45, 16 / 9, 0.1, 100);
camera.position.set(2.2, 1.6, 2.6);
const controls = new ArcballControls(camera, renderer.domElement, scene);
controls.setGizmosVisible(false);
controls.addEventListener('change', () => renderer.render(scene, camera));

effect(() => {
  const {width, height, pixelRatio} = size.get();
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(width, height, false);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  renderer.render(scene, camera);
});
// Release the renderer and controls when the cell runs again.
effect(() => () => {
  controls.dispose();
  renderer.dispose();
});

caption('A cube drawn with three. Drag to turn it.');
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
## Packages and controls

`d3` draws an SVG axis inside `view`. Move **Decades** to change its upper limit.
At 3, the axis runs from 1 to 1,000. The `effect` reads the slider's signal with `decades.get()`
and redraws the axis when that value changes.

```ts {#axis read="code output"}
import {axisBottom, scaleLog, select} from 'd3';
import {slider} from 'typerion:input';
import {effect} from 'typerion:signal';
import {caption, size, view} from 'typerion:view';

export const decades = slider({label: 'Decades', min: 1, max: 6, value: 3, step: 1});

effect(() => {
  const {width} = size.get();
  const scale = scaleLog()
    .domain([1, 10 ** decades.get()])
    .range([12, width - 12]);
  select(view).selectAll('*').remove();
  select(view).append('g').attr('transform', 'translate(0 8)').call(axisBottom(scale).ticks(decades.get(), '~s'));
});

caption('A logarithmic axis with labeled powers of ten.');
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
## Packages and styles

`goober` returns a class name for the rules passed to `css`.

```ts {#badge read="code output"}
import {css} from 'goober';
import {view} from 'typerion:view';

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
## Limits

### Missing JavaScript types

`jsfxr` generates sound parameters in `coin`. This cell does not play audio.
Its import has a warning because the checker cannot find type declarations.

A package can run without types.
A package that requires Node.js APIs cannot run in a browser cell, even if its types are available.

```ts {#sound read="code output"}
import {sfxr} from 'jsfxr';

export const coin = sfxr.generate('pickupCoin');
```

<!-- cell rules -->
## Version pins

Typerion fetches npm packages from esm.sh and records their exact versions in the notebook's lock.
In Edit mode, open **Dependencies** to inspect the version pins for these examples.

Type declarations come from the package or its types package. They also cover subpaths such as
`three/addons/controls/ArcballControls.js`.

```toml {.lock}
[npm]
d3 = "7.9.0"
goober = "2.1.19"
hash-wasm = "4.12.0"
jsfxr = "1.4.1"
three = "0.186.1"
```
