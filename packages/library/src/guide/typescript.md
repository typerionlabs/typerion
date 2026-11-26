# TypeScript

A TypeScript cell is an ES module. It imports Typerion's modules, other cells as `cell:<name>`, and any
npm package by name, from esm.sh, pinned in the lock: write `'d3@7'` to choose a version. The editor
and the check have every module's types. A cell may `await` at its top level, and may use JSX.

## The modules

- `typerion:input`: the controls, `slider`, `number`, `text`, `date`, `datetime`, `color`, `file`,
  `play`, `choice`, `multiselect`, `toggle` and `button`. Each takes one object of options, as
  `slider({min: 0, max: 10, value: 5})`, and returns a signal. Code may set most with `.set()`, as a
  reader does, and only reads `button` and `file`. `play` is a clock with `pause()` and `stop()`. See `inputs`.
- `typerion:signal`: `signal`, `computed`, `effect` and `untrack`, for values that change. An `effect`
  may return a cleanup, which runs before its next run, and every effect stops when its cell runs
  again.
- `typerion:view`: what a cell shows. A cell shows one face: a second `chart`, `svg`, `table`,
  `canvas` or React view in the same cell is an error, so give each its own cell.
  - `chart(spec, {pick})` draws a Vega-Lite spec, or an Observable Plot figure from `Plot.plot`. See
    `charts`.
  - `table(rows, {select, key})` shows rows, and with `select`, `'one'` or `'many'`, returns the
    reader's picks.
  - `svg(markup)` shows an SVG figure.
  - `canvas(draw)` draws on the shell's `<canvas data-view>`, again whenever a signal it read changes.
    It returns `locate`, which turns a pointer event into drawing units.
  - `view` is the cell's `data-view` element, for anything the DOM can do.
  - `view`, `size`, `legend`, `canvas`, `caption`, `readout` and React's `mount` all need a view shell
    in the same cell: an ` ```html {for=<name>} ` fence after the cell, holding a `data-view` element,
    such as `<canvas data-view>` for `canvas` or `<div data-view>` for `mount`.
  - `caption(text)` puts a caption under the view, and `readout(text)` the view's live words, what the
    picture says right now. Each takes a signal to stay current.
    Neither works on a `table`, `chart` or `svg` output without a shell. To show plain text beside
    those outputs, export a string and insert it in a text cell as `${cell.comparison.summary}`.
  - `legend` labels a figure. `INKS` are the theme's colors, which any element takes as `data-ink`.
  - `theme` and `reducedMotion` are the reader's settings. `visible` says whether this cell is on
    screen, and `size` is its view's box.
- `typerion:react`: `mount(node)` renders React into the view, as `mount(<p>Hello</p>)`, and
  `useSignal(signal)` reads a signal in a component. React's types come from npm, as any package's do.
- `typerion:text` and `typerion:sql` are what text and SQL cells compile to. Write a text or SQL cell
  rather than call them.
- `typerion:<workspace>/<notebook>` imports another notebook's exports, such as `typerion:constants/math`.

## Showing a package element

Exporting a DOM element shares it with other cells. It does not draw it. Import `view` from
`typerion:view` and append the element to it. If the cell has no **HTML** tab, choose **Add HTML view**
in its diagnostics, then run the cell. That action adds `<div data-view></div>` in the new tab.
When copying a cell from **JavaScript packages**, copy its HTML and CSS along with its TypeScript.

In a notebook file, the same working form is:

````markdown
---
typerion: 1
title: 'A page element'
---

```ts {#element read="code output"}
import {view} from 'typerion:view';

export const element = document.createElement('p');
element.textContent = 'Shown in the page';
view.append(element);
```

```html {for=element}
<div data-view></div>
```
````

For an Observable Plot figure without custom HTML, call `chart(figure)` from `typerion:view`.
Typerion uses plain TypeScript, not Observable's `viewof` syntax. For a reactive control, use
`slider` from `typerion:input` and read its signal with `.get()`.

## A control and an SVG figure

````markdown
---
typerion: 1
title: 'A gauge'
---

```ts {#gauge read="code output"}
import {slider} from 'typerion:input';
import {svg} from 'typerion:view';

export const amount = slider({label: 'Amount', min: 0, max: 100, value: 40, step: 1, unit: '%'});

svg(`<svg viewBox="0 0 100 10" role="img" aria-label="${amount.get()}% filled">
  <rect width="100" height="10" data-ink="grey" opacity="0.3" />
  <rect width="${amount.get()}" height="10" data-ink="blue" />
</svg>`);
```
````

## A table a reader picks from

````markdown
---
typerion: 1
title: 'Planets'
---

```csv {#planets key=name}
name,moons
Mercury,0
Earth,1
Mars,2
```

```ts {#picked read="code output"}
import {rows} from 'cell:planets';
import {table} from 'typerion:view';

export const picked = table(rows, {select: 'many', key: 'name'});
```

```ts {#moons}
import {picked} from 'cell:picked';

export const moons = picked.get().reduce((total, planet) => total + planet.moons, 0);
```
````

## A chart a reader picks from

````markdown
---
typerion: 1
title: 'Days'
---

```ts {#days read="code output"}
import {chart} from 'typerion:view';

const spec = {
  $schema: 'https://vega.github.io/schema/vega-lite/v6.json',
  description: 'Rain on each day of a week',
  data: {
    values: [
      {day: 1, rain: 2},
      {day: 2, rain: 5},
      {day: 3, rain: 1}
    ]
  },
  mark: 'bar',
  encoding: {x: {field: 'day', type: 'quantitative'}, y: {field: 'rain', type: 'quantitative'}},
  height: 200
} as const;

export const days = chart(spec, {pick: 'x', label: 'Days'});
```

```ts {#span}
import {days} from 'cell:days';

export const span = days.get().range;
```
````
