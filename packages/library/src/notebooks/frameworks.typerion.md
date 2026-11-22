---
typerion: 1
title: "Web UI frameworks"
summary: "React, Vue, Solid and lit-html, beside the plain DOM, all following one slider."
preview: "react"
---

<!-- cell intro -->
Connect a Typerion signal to a view in React, the plain DOM, Vue, Solid or lit-html.
These examples assume you know TypeScript, HTML and CSS, plus the framework you want to use.

## Shared signals

Every view below imports the same `level` and `count` signals from this cell.
Move **Level**, then click **Count** or **Halve** in any view: all five views follow the change.
`get()` reads a signal's value, and `set()` changes it. **Halve** rounds to a whole percentage.

```ts {#level read="code output"}
import {slider} from 'typerion:input';
import {signal} from 'typerion:signal';

/** The values every view below reads and writes. */
export const level = slider({label: 'Level', min: 0, max: 100, value: 64, step: 1, unit: '%'});
export const count = signal(0);
```

<!-- cell react-bridge -->
## React

`useSignal` reads a signal inside a component and renders that component again when the value changes.
`mount` renders the component into the view shell's `<div data-view>`.
Open the **HTML** and **CSS** tabs to see the shell and its styles; copy those with the TypeScript.

```ts {#react read="code output"}
import {mount, useSignal} from 'typerion:react';
import {caption} from 'typerion:view';
import {count, level} from 'cell:level';

function Meter() {
  // The component renders again when the slider moves. The cell does not run again.
  const value = useSignal(level);
  const clicks = useSignal(count);
  return (
    <div className="example">
      <button onClick={() => count.set(count.get() + 1)}>Count: {clicks}</button>
      <div className="meter">
        <div className="track">
          <div className="bar" data-ink="blue" style={{width: `${value}%`}} />
        </div>
        <output>{value}</output>
        <button onClick={() => level.set(Math.round(value / 2))}>Halve</button>
      </div>
    </div>
  );
}

mount(<Meter />);
caption('React, through typerion:react: useSignal reads the slider, and mount renders into the view.');
```

```html {for=react}
<div data-view></div>
```

```css {for=react}
.example {
  display: grid;
  justify-items: start;
  width: 100%;
  max-width: 32rem;
  gap: 12px;
}
.meter {
  display: flex;
  width: 100%;
  align-items: center;
  gap: 12px;
}
.track {
  flex: 1;
  height: 12px;
  border-radius: 6px;
  background: color-mix(in srgb, currentColor 14%, transparent);
}
.bar {
  height: 100%;
  border-radius: 6px;
  background: currentColor;
}
output {
  min-width: 3ch;
  text-align: end;
  font-variant-numeric: tabular-nums;
}
button {
  min-height: 44px;
  padding: 0 16px;
  border: 1.5px solid currentColor;
  border-radius: 8px;
  background: none;
  color: inherit;
  font: inherit;
}
```

<!-- cell dom-bridge -->
## The plain DOM

An `effect` tracks the signals it reads and runs again when either value changes.
Here it updates the bar, number and count button without running the whole cell again.
The click handlers write to the same signals with `set()`.

```ts {#dom read="code output"}
import {effect} from 'typerion:signal';
import {caption, view} from 'typerion:view';
import {count, level} from 'cell:level';

view.innerHTML = `<div class="example">
  <button class="count">Count: 0</button>
  <div class="meter">
    <div class="track"><div class="bar" data-ink="orange"></div></div>
    <output></output>
    <button class="halve">Halve</button>
  </div>
</div>`;
const bar = view.querySelector<HTMLElement>('.bar');
const number = view.querySelector('output');
const counter = view.querySelector('.count');
view.querySelector('.halve')?.addEventListener('click', () => level.set(Math.round(level.get() / 2)));
counter?.addEventListener('click', () => count.set(count.get() + 1));

// Keep signal reads inside the effect so the cell's DOM is created only once.
effect(() => {
  const value = level.get();
  bar?.style.setProperty('width', `${value}%`);
  if (number !== null) {
    number.textContent = String(value);
  }
  if (counter !== null) {
    counter.textContent = `Count: ${count.get()}`;
  }
});

caption('No framework: the DOM, and an effect that updates it.');
```

```html {for=dom}
<div data-view></div>
```

```css {for=dom}
.example {
  display: grid;
  justify-items: start;
  width: 100%;
  max-width: 32rem;
  gap: 12px;
}
.meter {
  display: flex;
  width: 100%;
  align-items: center;
  gap: 12px;
}
.track {
  flex: 1;
  height: 12px;
  border-radius: 6px;
  background: color-mix(in srgb, currentColor 14%, transparent);
}
.bar {
  height: 100%;
  border-radius: 6px;
  background: currentColor;
}
output {
  min-width: 3ch;
  text-align: end;
  font-variant-numeric: tabular-nums;
}
button {
  min-height: 44px;
  padding: 0 16px;
  border: 1.5px solid currentColor;
  border-radius: 8px;
  background: none;
  color: inherit;
  font: inherit;
}
```

<!-- cell vue-bridge -->
## Vue

An `effect` copies both Typerion signals into Vue refs, which the render function reads through `.value`.
The second `effect` returns a cleanup function so Vue unmounts when this cell runs again.

```ts {#vue read="code output"}
import {createApp, h, shallowRef} from 'vue';
import {effect} from 'typerion:signal';
import {caption, view} from 'typerion:view';
import {count, level} from 'cell:level';

// A Vue ref that follows the slider, so Vue renders again when it moves.
const value = shallowRef(0);
const clicks = shallowRef(0);
effect(() => {
  value.value = level.get();
  clicks.value = count.get();
});

const app = createApp({
  render: () =>
    h('div', {class: 'example'}, [
      h('button', {onClick: () => count.set(count.get() + 1)}, `Count: ${clicks.value}`),
      h('div', {class: 'meter'}, [
        h('div', {class: 'track'}, [h('div', {class: 'bar', 'data-ink': 'green', style: {width: `${value.value}%`}})]),
        h('output', value.value),
        h('button', {onClick: () => level.set(Math.round(value.value / 2))}, 'Halve')
      ])
    ])
});
app.mount(view);
// An effect that reads nothing runs once, and its cleanup runs when the cell does again.
effect(() => () => app.unmount());

caption('Vue, with a ref that an effect keeps in step with the slider.');
```

```html {for=vue}
<div data-view></div>
```

```css {for=vue}
.example {
  display: grid;
  justify-items: start;
  width: 100%;
  max-width: 32rem;
  gap: 12px;
}
.meter {
  display: flex;
  width: 100%;
  align-items: center;
  gap: 12px;
}
.track {
  flex: 1;
  height: 12px;
  border-radius: 6px;
  background: color-mix(in srgb, currentColor 14%, transparent);
}
.bar {
  height: 100%;
  border-radius: 6px;
  background: currentColor;
}
output {
  min-width: 3ch;
  text-align: end;
  font-variant-numeric: tabular-nums;
}
button {
  min-height: 44px;
  padding: 0 16px;
  border: 1.5px solid currentColor;
  border-radius: 8px;
  background: none;
  color: inherit;
  font: inherit;
}
```

<!-- cell solid-bridge -->
## Solid

The same bridge uses Solid's `createSignal` for local state.
This example uses `solid-js/html` templates: passing the `value` and `clicks` accessor functions keeps their contents reactive.
The cleanup calls the disposer returned by `render`.

```ts {#solid read="code output"}
import {createSignal} from 'solid-js';
import html from 'solid-js/html';
import {render} from 'solid-js/web';
import {effect} from 'typerion:signal';
import {caption, view} from 'typerion:view';
import {count, level} from 'cell:level';

// A Solid signal that follows the slider. Solid updates only the parts that read it.
const [value, setValue] = createSignal(0);
const [clicks, setClicks] = createSignal(0);
effect(() => {
  setValue(level.get());
  setClicks(count.get());
});

const dispose = render(
  () => html`<div class="example">
    <button onClick=${() => count.set(count.get() + 1)}>Count: ${clicks}</button>
    <div class="meter">
      <div class="track"><div class="bar" data-ink="violet" style=${() => `width: ${value()}%`}></div></div>
      <output>${value}</output>
      <button onClick=${() => level.set(Math.round(value() / 2))}>Halve</button>
    </div>
  </div>`,
  view
);
effect(() => () => dispose());

caption('Solid, with a signal of its own that an effect keeps in step with the slider.');
```

```html {for=solid}
<div data-view></div>
```

```css {for=solid}
.example {
  display: grid;
  justify-items: start;
  width: 100%;
  max-width: 32rem;
  gap: 12px;
}
.meter {
  display: flex;
  width: 100%;
  align-items: center;
  gap: 12px;
}
.track {
  flex: 1;
  height: 12px;
  border-radius: 6px;
  background: color-mix(in srgb, currentColor 14%, transparent);
}
.bar {
  height: 100%;
  border-radius: 6px;
  background: currentColor;
}
output {
  min-width: 3ch;
  text-align: end;
  font-variant-numeric: tabular-nums;
}
button {
  min-height: 44px;
  padding: 0 16px;
  border: 1.5px solid currentColor;
  border-radius: 8px;
  background: none;
  color: inherit;
  font: inherit;
}
```

<!-- cell lit-bridge -->
## lit-html

Call `render` inside an `effect` to update a template when either signal changes.
lit-html updates the changed parts of the DOM, and its `@click` bindings write back to the shared signals.

```ts {#lit read="code output"}
import {html, render} from 'lit-html';
import {effect} from 'typerion:signal';
import {caption, view} from 'typerion:view';
import {count, level} from 'cell:level';

// lit-html renders the template again whenever the slider moves, and changes only what differs.
effect(() => {
  const value = level.get();
  const clicks = count.get();
  render(
    html`<div class="example">
      <button @click=${() => count.set(count.get() + 1)}>Count: ${clicks}</button>
      <div class="meter">
        <div class="track"><div class="bar" data-ink="red" style="width: ${value}%"></div></div>
        <output>${value}</output>
        <button @click=${() => level.set(Math.round(value / 2))}>Halve</button>
      </div>
    </div>`,
    view
  );
});

caption('lit-html, the templates under Lit, rendered from an effect.');
```

```html {for=lit}
<div data-view></div>
```

```css {for=lit}
.example {
  display: grid;
  justify-items: start;
  width: 100%;
  max-width: 32rem;
  gap: 12px;
}
.meter {
  display: flex;
  width: 100%;
  align-items: center;
  gap: 12px;
}
.track {
  flex: 1;
  height: 12px;
  border-radius: 6px;
  background: color-mix(in srgb, currentColor 14%, transparent);
}
.bar {
  height: 100%;
  border-radius: 6px;
  background: currentColor;
}
output {
  min-width: 3ch;
  text-align: end;
  font-variant-numeric: tabular-nums;
}
button {
  min-height: 44px;
  padding: 0 16px;
  border: 1.5px solid currentColor;
  border-radius: 8px;
  background: none;
  color: inherit;
  font: inherit;
}
```

<!-- cell adding-one -->
## Adding a framework

Import a browser-compatible npm package by name and mount it into the shell's `data-view` element.
Use an `effect` to pass Typerion signal values to its update API or local state.
If it needs an unmount or dispose call, return that call in an effect's cleanup function, as Vue and Solid do above.

In edit mode, run the Vue or Solid cell again, then click **Count**.
Its view should appear once and still share the count with the other views.

```toml {.lock}
[npm]
lit-html = "3.3.3"
react = "19.3.1"
react-dom = "19.3.1"
solid-js = "1.9.17"
vue = "3.5.44"
```
