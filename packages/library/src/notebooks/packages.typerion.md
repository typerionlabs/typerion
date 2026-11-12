---
typerion: 1
title: "JavaScript packages"
summary: "Five kinds of JavaScript library a cell can import, from a 3D renderer to one with no types."
---

<!-- cell intro -->
Any package on npm imports by name. The host fetches it from esm.sh at an exact version, gives the
editor its types, and runs it in the notebook's sandbox. Each cell below is one kind of library: a 3D
renderer, a charting toolkit, a styling library, one built on WebAssembly, and one with no types at
all. None of them needs anything from its author but the import.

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

```ts {#digest read="code output"}
import {sha256} from 'hash-wasm';

// hash-wasm runs SHA-256 in WebAssembly, which it compiles in the sandbox.
export const digest = await sha256('typerion');
```

```ts {#sound read="code output"}
import {sfxr} from 'jsfxr';

// jsfxr has no types, on npm or anywhere else. The editor says so at the import and treats its values
// as any, and the cell runs anyway.
export const coin = sfxr.generate('pickupCoin');
```

<!-- cell rules -->
## What the host does for every package

It pins the version on first import, so a notebook runs the same code tomorrow. It finds the types
esm.sh names, then those a package's types package maps to a subpath, and warns where there are none.
It loads every package after the page has painted, so a heavy library never holds up the page,
only its own cell and the cells after it.

```toml {.lock}
[npm]
d3 = "7.9.0"
goober = "2.1.19"
hash-wasm = "4.12.0"
jsfxr = "1.4.1"
three = "0.186.1"
```
