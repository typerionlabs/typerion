---
typerion: 1
title: "Web UI frameworks"
summary: "Keep five views in sync as each reads and changes the same two values."
preview: "react"
---

<!-- cell intro -->
Connect shared values to a view in React, the plain DOM, Vue, Solid or lit-html.
These examples assume you know TypeScript, HTML and CSS, plus the framework you want to use.
Move **Level**, then click **Count** in any view to update all five.

## Shared signals

Every view imports the same `level` and `count` signals from this cell.
`get()` reads a signal's current value, and `set()` changes it.
The views read both values and write changes back to the shared signals.

**Count** increases the shared count by one.
**Halve** divides the shared level by two and rounds to a whole percentage.
Either button updates every view, and **Halve** also moves the **Level** slider.

```ts {#level read="code output"}
import {slider} from 'typerion:input';
import {signal} from 'typerion:signal';

export const level = slider({label: 'Level', min: 0, max: 100, value: 64, step: 1, unit: '%'});
export const count = signal(0);
```

<!-- cell react-bridge -->
## React

`useSignal` reads a signal inside a component and renders that component again when the value changes.
Here it reads both `level` and `count`.
The button handlers write back with `set()`.

The view shell is the HTML and CSS attached to a code cell.
Open **HTML** to see its `<div data-view>` element, then **CSS** to see its styles.
`mount` renders the component into that element.
Copy the HTML and CSS with the TypeScript when you reuse the example.

```ts {#react read="code output"}
import {mount, useSignal} from 'typerion:react';
import {caption} from 'typerion:view';
import {count, level} from 'cell:level';

function Meter() {
  // Read through `useSignal` so either value updates the component without running the whole cell.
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
caption('React reads both shared signals with useSignal. The buttons write changes back with set().');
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

`view` is the view shell's element marked with `data-view`, here a `<div>`.
An `effect` tracks the signals it reads and runs again when either value changes.
It updates the bar, level number and count button without running the whole cell again.
The click handlers write back to the shared signals with `set()`.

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

caption('The plain DOM uses an effect to update both values. Click handlers write to the shared signals.');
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

An `effect` copies both shared signals' values into Vue refs.
The render function reads those refs through `.value`, and button handlers write back to the shared signals.
The second `effect` returns a cleanup function that unmounts Vue when the cell runs again.

```ts {#vue read="code output"}
import {createApp, h, shallowRef} from 'vue';
import {effect} from 'typerion:signal';
import {caption, view} from 'typerion:view';
import {count, level} from 'cell:level';

// Bridge both shared values into Vue refs so Vue tracks their changes.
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
// An effect with no signal reads holds cleanup until the cell runs again.
effect(() => () => app.unmount());

caption('Vue reads refs kept in sync by an effect. The buttons write to the shared signals.');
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

An `effect` copies both shared signals' values into local state made with Solid's `createSignal`.
The `solid-js/html` template reads the `value` and `clicks` accessor functions to track their changes.
Button handlers write back to the shared signals.
The cleanup calls the disposer returned by `render` when the cell runs again.

```ts {#solid read="code output"}
import {createSignal} from 'solid-js';
import html from 'solid-js/html';
import {render} from 'solid-js/web';
import {effect} from 'typerion:signal';
import {caption, view} from 'typerion:view';
import {count, level} from 'cell:level';

// Bridge both shared values into Solid signals so Solid tracks their changes.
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

caption('Solid reads local signals kept in sync by an effect. The buttons write to the shared signals.');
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

Call `render` inside an `effect` to update the template when either shared signal changes.
lit-html updates the changed parts of the DOM.
Its `@click` bindings write back to the shared signals.

```ts {#lit read="code output"}
import {html, render} from 'lit-html';
import {effect} from 'typerion:signal';
import {caption, view} from 'typerion:view';
import {count, level} from 'cell:level';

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

caption('lit-html renders both values from an effect. Click bindings write to the shared signals.');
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
## Connect another framework

Import a browser-compatible npm package by name and mount it into `view`.
Use an `effect` to pass shared signal values to its update API or local state.
Keep signal reads inside that bridge so a value change updates the view without running the whole cell.
Write changes back with `set()` in event handlers.

## Try a change

Choose **Edit a copy** to enter Edit mode.
Run the Vue or Solid cell again, then click **Count** in its view.
The view appears once, and its count stays in sync with the other views.

## Limits

Vue and Solid track their own local state, not Typerion signals.
The `effect` in each example copies shared values into that state.
If the framework needs an unmount or dispose call, return a cleanup function from the `effect` callback.
Vue and Solid show this cleanup pattern.

```toml {.lock}
[npm]
lit-html = "3.3.3"
react = "19.3.1"
react-dom = "19.3.1"
solid-js = "1.9.17"
vue = "3.5.44"
```
