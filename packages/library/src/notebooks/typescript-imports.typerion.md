---
typerion: 1
title: "TypeScript imports"
summary: "What a TypeScript cell can import, with working examples."
---

<!-- cell intro -->
Use TypeScript imports to connect controls to displays and reuse values from other cells or
notebooks. You need basic TypeScript. Choose **Edit a copy** to change the examples.
TypeScript freezes shared plain objects and arrays. Make your own copy to change them.
Controls and signals stay live through their methods. Stateful objects are not frozen.

Opening this notebook starts a run. In Edit, a code change waits for **Run** or **Run all** and is
marked **edited since**. Run or ⌘/Ctrl+Enter runs this cell. Shift+Enter runs code and moves to the next cell.
See [How cells run](/guide/cells-and-values.md) for the shortcuts, execution rules and limits.

The first cell imports `INKS`, the theme's ink names, and `view`, this cell's `data-view` element.
Change the page theme to see the swatches resolve to different colors.

```ts {#inks read="code output"}
import {caption, INKS, view} from 'typerion:view';

// INKS is the platform's list of the inks every picture draws with, and InkName, the type of one of
// them, is derived from it, so a loop over the list and a value typed by name agree as the theme
// grows. The view is this cell's element in its own frame. Any element in it takes an ink as
// data-ink, a legend names the same inks, and a canvas asks for one by name, so none of them can
// disagree. Flip the theme and watch them resolve again.
for (const ink of INKS) {
  const swatch = document.createElement('li');
  swatch.dataset.ink = ink;
  swatch.textContent = ink;
  view.append(swatch);
}

caption('The six inks, as the theme resolves them.');
```

```html {for=inks}
<ul data-view></ul>
```

```css {for=inks}
ul {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(88px, 1fr));
  gap: 0.75rem;
}
li {
  display: grid;
  gap: 0.3rem;
  font-family: ui-monospace, monospace;
  font-size: 0.85rem;
}
li::before {
  content: '';
  height: 44px;
  border-radius: 8px;
  background: currentColor;
}
```

<!-- cell controls -->
## Controls and signals

Each control from `typerion:input` returns a signal. Read its current value with `.get()`, and
share it with later cells using `export`.

Move **amount** to change the gauge, turn off **Fill the gauge** to dim it, or choose another
**ink**. Play **clock** to turn the hand; **Random amount** changes the slider from code.
Moving **amount** also stops the clock.

The HTML fence gives `canvas` its `<canvas data-view>` element. Its drawing reads the signals
inside a callback, so a control change redraws the gauge without running the whole cell.

```ts {#gauge read="code output"}
import {button, choice, play, slider, toggle} from 'typerion:input';
import {effect, signal} from 'typerion:signal';
import {canvas, caption, INKS, legend, readout} from 'typerion:view';

const CLOCK_SECONDS = 10;
const RING_WIDTH = 28;

// Each input is a signal the reader sets with a control the notebook renders under this cell's picture,
// since a control lives in the cell of the thing it drives. A label defaults to the exported name. The
// step is also the precision of every hole that prints the value: without one, a drag hands out a
// float with fifteen digits.
export const amount = slider({min: 0, max: 100, value: 40, step: 0.01, unit: '%'});

export const isFilled = toggle({value: true, label: 'Fill the gauge'});

// A handful of options is a row of chips, which wraps on a narrow phone rather than hiding one. The
// options are the inks above, less the gray the gauge keeps for its hand.
export const ink = choice({options: INKS.filter(name => name !== 'grey'), value: 'blue'});

// Seconds elapsed while playing, with play and restart buttons. It starts over after ten seconds.
export const clock = play({label: 'clock', duration: CLOCK_SECONDS, loop: true});

// A button counts its presses from 0. Code that reads it runs at 0 and again on each press, so an
// action waits for the first. This one moves the slider, which code may do as well as the reader.
export const roll = button({label: 'Random amount'});
effect(() => {
  if (roll.get() > 0) {
    amount.set(1 + Math.floor(Math.random() * 100));
  }
});

// The caption says what the picture is. The readout says what it is saying right now.
caption('A gauge of the slider, a hand that turns while the clock plays, and a legend in the chosen ink.');
const words = signal('');
readout(words);

// The legend and the drawing name the same inks, so they cannot disagree.
effect(() => legend([{ink: ink.get(), label: 'the gauge'}, {ink: 'grey', label: 'the hand'}]));

// A reader who takes hold of the amount expects the picture to hold still, so a move stops the clock.
// It returns to zero, and its play button follows.
effect(() => {
  amount.get();
  clock.stop();
});

// The drawing runs again whenever a signal it read changes, the frame resizes, or the theme flips, in
// place, without running the cell again.
canvas(({context, width, height, color}) => {
  const center = {x: width / 2, y: height / 2};
  const radius = Math.min(width, height) / 2 - RING_WIDTH;
  const fraction = amount.get() / 100;
  context.lineWidth = RING_WIDTH;
  context.lineCap = 'round';
  context.strokeStyle = color(ink.get());
  context.globalAlpha = isFilled.get() ? 1 : 0.2;
  context.beginPath();
  context.arc(center.x, center.y, radius, -Math.PI / 2, -Math.PI / 2 + fraction * Math.PI * 2);
  context.stroke();
  context.globalAlpha = 1;

  const turn = (clock.get() / CLOCK_SECONDS) * Math.PI * 2 - Math.PI / 2;
  context.lineWidth = 4;
  context.strokeStyle = color('grey');
  context.beginPath();
  context.moveTo(center.x, center.y);
  context.lineTo(center.x + Math.cos(turn) * (radius - RING_WIDTH), center.y + Math.sin(turn) * (radius - RING_WIDTH));
  context.stroke();

  words.set(`${amount.get()}% in ${ink.get()}`);
});
```

```html {for=gauge}
<canvas data-view width="640" height="320"></canvas>
```

```css {for=gauge}
canvas {
  max-width: 480px;
}
```

<!-- cell rules -->
## Import earlier cells

Import an earlier cell's exports with `cell:<name>`. This cell reads `amount` and `isFilled` from
`cell:gauge`, then uses `computed` to derive a summary and a week of amounts.
`GOLDEN_RATIO`, the golden ratio, comes from the constants set `typerion:constants/math`.

Choose **Today** and **Rest days** to change the week used by the charts below. Today gets the
slider's amount; each day away divides it by another power of `GOLDEN_RATIO`, and a rest day gets zero.

A signal read at the top level makes the whole cell run again when it changes. Read it inside an
`effect` or a drawing, and only that part runs again. Here, `effect` counts summary changes in
`changes`; `untrack` lets it read the count without making that count another trigger.

```ts {#signals read="code output"}
import {choice, multiselect} from 'typerion:input';
import {GOLDEN_RATIO} from 'typerion:constants/math';
import {computed, effect, signal, untrack} from 'typerion:signal';
import {amount, isFilled} from 'cell:gauge';

export const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const;

// Past a handful of options the same call renders a menu. It is declared here because the week below is
// what it drives, and it renders under this cell.
export const weekday = choice({label: 'Today', options: WEEKDAYS, value: 'Wednesday'});

// Any number of options, or none, as chips that each turn on and off. Its value is the picks, in the
// options' order.
export const restDays = multiselect({label: 'Rest days', options: WEEKDAYS, value: ['Saturday', 'Sunday']});

// A signal this cell owns. The effect below counts with it.
export const changes = signal(0);

// Derived from the inputs. A cell that reads it at its top level runs again when the inputs move.
export const summary = computed(() => (isFilled.get() ? `${amount.get()}% filled` : 'an empty gauge'));

export const week = computed(() => {
  const today = WEEKDAYS.indexOf(weekday.get());
  const rest = restDays.get();
  return WEEKDAYS.map((day, index) => ({
    day,
    amount: rest.includes(day) ? 0 : Math.round(amount.get() / GOLDEN_RATIO ** Math.abs(index - today))
  }));
});

// Runs now, and again whenever a signal it read changes, without running this cell again. The count is
// read through untrack so that writing it does not wake the effect that wrote it.
effect(() => {
  summary.get();
  changes.set(untrack(() => changes.get()) + 1);
});
```

<!-- cell chart-controls -->
## Controls that change a chart

The next cell reads `week` and draws it with `chart` from `typerion:view`. Try **Amount band**:
bars within its two values stay opaque. **Daily goal** moves the dashed line.

Change **Title** or add **Notes** under the day labels. **Week of** dates the bars from that week's
Monday, and **Away** outlines the days in its date range. **Reminder** uses your local time, while
**Bar color** sets the bars' color.

With `{pick: 'x'}`, the chart also returns a signal of the reader's pick. Click a bar, drag across
several, or use the day checkboxes. The `picks` cell below reads the chosen categories.

```ts {#entry read="code output"}
import {color, date, datetime, number, slider, text} from 'typerion:input';
import {chart} from 'typerion:view';
import {week} from 'cell:signals';

const DAY_MS = 86_400_000;

// A pair for a slider's value draws two thumbs, and the pair always reads low then high. Its days show
// in full ink, and the rest muted. Each value is a box as well: tap it, type a number, press Enter.
export const band = slider({label: 'Amount band', min: 0, max: 100, value: [20, 60], step: 1, unit: '%'});

// A number with no sensible range is typed, and held to any bounds it has. It draws the goal line.
export const goal = number({label: 'Daily goal', value: 20, min: 0, unit: '%'});

// Text on one line names the chart, and text on several lines is its caption. The cell runs again once
// typing pauses.
export const title = text({label: 'Title', value: 'The week', placeholder: 'Name the week'});
export const notes = text({label: 'Notes', value: '', lines: 3, placeholder: 'A caption for the chart'});

// A day, typed or picked from a calendar, as a Date at midnight UTC, the way a data cell's dates are.
// The bars are dated in the week it falls in, from its Monday.
export const start = date({label: 'Week of', value: '2026-10-26'});

// A pair for a date's value picks a range from one calendar, start then end. Its days are drawn as
// outlines.
export const away = date({label: 'Away', value: ['2026-10-27', '2026-10-28']});

// A date and time on the reader's own clock, so nine is nine in the morning wherever they read it. It
// names the reminder under the title.
export const reminder = datetime({label: 'Reminder', value: '2026-10-29T09:00'});

// A color, as hex, which the bars are drawn in.
export const barColor = color({label: 'Bar color', value: '#4682b4'});

const [low, high] = band.get();
const [awayFrom, awayTo] = away.get();
const monday = start.get().getTime() - ((start.get().getUTCDay() + 6) % 7) * DAY_MS;
const days = week.get().map(({day, amount}, index) => {
  const at = monday + index * DAY_MS;
  return {
    date: `${day.slice(0, 3)} ${new Date(at).getUTCDate()}`,
    amount,
    isInBand: amount >= low && amount <= high,
    isAway: at >= awayFrom.getTime() && at <= awayTo.getTime()
  };
});
// Read on the reader's clock, which is the reminder's.
const time = reminder.get();
const when = `${time.toLocaleString('en-US', {weekday: 'short'})} ${time.getDate()}, ${String(time.getHours()).padStart(2, '0')}:${String(time.getMinutes()).padStart(2, '0')}`;
const reached = days.filter(({amount}) => amount >= goal.get()).length;
const caption = notes.get().trim();

// With `pick`, the chart is an input too: a click on a bar picks its day, a drag across bars picks
// those it covers, and the days' pills under the chart pick by keyboard.
export const dayPick = chart(
  {
  $schema: 'https://vega.github.io/schema/vega-lite/v6.json',
  description: 'The week of the amount, the days in the band in full ink, with a line at the goal',
  title: {
    text: title.get(),
    subtitle: [`${reached} of ${days.length} days reach the ${goal.get()}% goal`, `Reminder ${when}`]
  },
  data: {values: days},
  encoding: {y: {field: 'amount', type: 'quantitative', title: 'Amount (%)'}},
  layer: [
    {
      mark: 'bar',
      encoding: {
        // The caption sits under the days, a line for each of its lines.
        x: {field: 'date', type: 'ordinal', sort: null, axis: {titleFontWeight: 'normal', titleAnchor: 'start'}, title: caption === '' ? null : caption.split('\n')},
        opacity: {condition: {test: 'datum.isInBand', value: 1}, value: 0.25},
        color: {value: barColor.get()},
        stroke: {value: barColor.get()},
        // A day away is its outline alone.
        fillOpacity: {condition: {test: 'datum.isAway', value: 0}, value: 1},
        strokeWidth: {condition: {test: 'datum.isAway', value: 1.5}, value: 0}
      }
    },
    // A rule across the whole chart at the goal.
    {mark: {type: 'rule', strokeDash: [4, 3]}, encoding: {y: {datum: goal.get()}}}
  ]
  },
  {pick: 'x', label: 'Days'}
);
```

<!-- cell date-picks -->
## Pick a date range

The running total uses a time axis, so its pick is a pair of dates. Drag across the chart or change
the dates in its control. Compare `spanDays` in the `picks` cell with `chartDays`, the bar chart's
category labels.

```ts {#running read="code output"}
import {chart} from 'typerion:view';
import {week} from 'cell:signals';
import {start} from 'cell:entry';

const DAY_MS = 86_400_000;

const monday = start.get().getTime() - ((start.get().getUTCDay() + 6) % 7) * DAY_MS;
const amounts = week.get().map(({amount}) => amount);
const rows = amounts.map((_, index) => ({
  date: new Date(monday + index * DAY_MS).toISOString().slice(0, 10),
  total: amounts.slice(0, index + 1).reduce((sum, amount) => sum + amount, 0)
}));

// A time axis picks a range of days: drag across the chart, or set the dates under it.
export const span = chart(
  {
    $schema: 'https://vega.github.io/schema/vega-lite/v6.json',
    description: 'The running total through the week',
    height: 120,
    data: {values: rows},
    mark: {type: 'area', line: true, opacity: 0.4},
    encoding: {
      x: {field: 'date', type: 'temporal', title: 'Day', axis: {format: '%a %d', tickCount: 7}},
      y: {field: 'total', type: 'quantitative', title: 'Running total (%)'}
    }
  },
  {pick: 'x'}
);
```

<!-- cell reader-file -->
## Read a file

Choose a small text file and check its line count below. `file` returns a signal of a browser `File`;
`isEmpty` lets this example show zero before you choose one.

```ts {#upload read="code output"}
import {file} from 'typerion:input';

// A file the reader chooses, which never leaves their browser, as the browser's own File. isEmpty
// says whether there is one yet. A cell that calls get() before there is one waits for one.
export const upload = file({accept: ['.txt', '.csv', '.md']});

// Each line ends at a line break, as Python's splitlines and R's readLines count them, so an empty
// file has none.
const text = upload.isEmpty ? '' : await upload.get().text();
const parts = text.split(/\r\n|\n|\r/);
export const lines = parts.at(-1) === '' ? parts.length - 1 : parts.length;
```

<!-- cell upload-lines -->
Lines in the file: ${cell.upload.lines}.

<!-- cell table-picks -->
## Pick table rows

`table` shows the week's rows and returns a signal of selected rows when `select` is set.
Select **Wednesday**, then move **amount**. The `day` key keeps the selection on Wednesday as
its amount changes.

The next cell reads both the table and chart picks. Look at `pickedDays` and `pickedAmount` for
the selected table rows, `chartDays` for the bar chart, and `spanDays` for the date range.
An empty table selection means no rows; an unselected chart axis means its whole extent.

```ts {#table read="code output"}
import {table} from 'typerion:view';
import {week} from 'cell:signals';

// Rows of objects are a table, a column per key, which a reader can sort, filter and page. With
// select, the reader picks rows too, and the table returns a signal of the picks. The key keeps a pick
// on its day while the slider changes the amounts.
export const picked = table(week.get(), {select: 'many', key: 'day'});
```

```ts {#picks read="code output"}
import {picked} from 'cell:table';
import {dayPick} from 'cell:entry';
import {span} from 'cell:running';

// The picks are the table's own rows, typed as they are, so day is a weekday and amount a number.
// Read at the top level, so this cell runs again with every pick.
const days = picked.get();
export const pickedDays = days.map(({day}) => day);
export const pickedAmount = days.reduce((sum, {amount}) => sum + amount, 0);

// A chart's pick is in the chart's own units: the week chart's days as it labels them, and the running
// total's days as Dates. Nothing picked means everything.
export const chartDays = dayPick.get().categories ?? [];
export const spanDays = (span.get().range ?? []).map(day => day.toISOString().slice(0, 10));
```

<!-- cell packages -->
## Import a package

`d3-format` is an npm package, fetched from esm.sh and pinned in the notebook's lock. Its `format`
function formats the percentages beside these SVG bars.

This cell reads `week` at the top level, so moving **amount** runs the cell again and replaces its
figure. Compare that with the gauge's drawing callback, which redraws in place.

```ts {#bars read="code output"}
import {format} from 'd3-format';
import {svg} from 'typerion:view';
import {amount, ink} from 'cell:gauge';
import {week} from 'cell:signals';

// A package from esm.sh, with its types fetched for the editor.
const formatShare = format('.0%');

const ROW_HEIGHT = 14;
const BAR_HEIGHT = 10;
const LABEL_WIDTH = 30;
const BAR_WIDTH = 100;

// Read at the top level, so this cell runs again, and the figure with it, at every step of the slider.
// The gauge above redraws instead, because it reads the slider inside its drawing.
const days = week.get();

const rows = days.map(({day, amount: share}, index) => `<g data-ink="${ink.get()}" transform="translate(0 ${index * ROW_HEIGHT})">
  <text y="${BAR_HEIGHT / 2}" dominant-baseline="middle" font-size="8" fill="currentColor">${day.slice(0, 3)}</text>
  <rect x="${LABEL_WIDTH}" width="${Math.max(share, 1)}" height="${BAR_HEIGHT}" rx="5" fill="currentColor" />
  <text x="${LABEL_WIDTH + Math.max(share, 1) + 3}" y="${BAR_HEIGHT / 2}" dominant-baseline="middle" font-size="8" fill="currentColor">${formatShare(share / 100)}</text>
</g>`);

// An SVG document is a figure. Its inks follow the page's theme.
svg(`<svg viewBox="0 0 ${LABEL_WIDTH + BAR_WIDTH + 30} ${days.length * ROW_HEIGHT}" width="480" role="img" aria-label="The week, today at ${amount.get()}%">
${rows.join('\n')}
</svg>`);
```

<!-- cell view-environment -->
## Read the view's environment

Scroll this display into view, then change the page theme. Its `effect` reads the environment
signals from `typerion:view`: the theme, reduced-motion preference, visibility and view size.
It updates the `data-view` element when those signals change.

```ts {#environment read="code output"}
import {effect} from 'typerion:signal';
import {reducedMotion, size, theme, view, visible} from 'typerion:view';

// The environment signals are the page's, as the reader's settings and scrolling resolve them. A view
// below the fold is paused by the browser, so its size is known once it has been on screen.
effect(() => {
  const box = size.get();
  view.replaceChildren(
    ...describe('theme', theme.get()),
    ...describe('reducedMotion', String(reducedMotion.get())),
    ...describe('visible', String(visible.get())),
    ...describe('size', `${Math.round(box.width)} × ${Math.round(box.height)}`)
  );
});

function describe(term: string, value: string): readonly HTMLElement[] {
  const name = document.createElement('dt');
  name.textContent = term;
  const detail = document.createElement('dd');
  detail.textContent = value;
  return [name, detail];
}
```

```html {for=environment}
<dl data-view></dl>
```

```css {for=environment}
dl {
  display: grid;
  grid-template-columns: max-content 1fr;
  gap: 0.25rem 1rem;
  margin: 0;
  font-family: ui-monospace, monospace;
}
dt {
  color: var(--ink-grey);
}
dd {
  margin: 0;
}
```

<!-- cell text -->
## Live values in text

A text cell reads earlier exports with `${cell.<name>.<export>}` and needs no imports. Write the
cell name in camel case, so `star-colors` becomes `starColors`; leave the export's name unchanged.

A placeholder given a signal follows it: the slider is at ${cell.gauge.amount}% and today is
${cell.signals.weekday}. Calling `.get()` inside a placeholder is a top-level read, so this whole
text cell runs again when the slider moves: twice the amount is ${cell.gauge.amount.get() * 2}.
The summary is "${cell.signals.summary}". The effect's run count is ${cell.signals.changes}.

Write a citation as `[@oeis]` to cite the notebook's own source list [@oeis]. Importing `GOLDEN_RATIO`
does not add a citation; its source belongs to the constants set.

<!-- cell notebooks -->
## Import another notebook

Import another notebook's exports cell, its last code cell, with `typerion:<workspace>/<notebook>`.
Only the cells needed by those exports run with the import.

[The colors of stars](/examples/stars) exports `computeGlowColor`, a TypeScript function that
computes a glow color for a temperature. Change a value in `KELVINS` to try it here.

[Exoplanets](/examples/exoplanets) exports Python data as well as a Python function.
TypeScript can read its `systems` data, as the final table shows; the function stays in Python.

```ts {#star-colors read="code output"}
import {computeGlowColor} from 'typerion:examples/stars';
import {caption, view} from 'typerion:view';

const KELVINS = [3000, 4500, 5800, 7500, 10000, 20000];

// A function from another notebook runs here, in this cell, as if it were written above.
for (const kelvin of KELVINS) {
  const swatch = document.createElement('li');
  swatch.style.setProperty('--glow', computeGlowColor(kelvin));
  swatch.textContent = `${kelvin.toLocaleString('en-US')} K`;
  view.append(swatch);
}

caption('Six temperatures, each in the color a body that hot glows, by the stars notebook.');
```

```html {for=star-colors}
<ul data-view></ul>
```

```css {for=star-colors}
ul {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(88px, 1fr));
  gap: 0.75rem;
}
li {
  display: grid;
  gap: 0.3rem;
  font-family: ui-monospace, monospace;
  font-size: 0.85rem;
}
li::before {
  content: '';
  height: 44px;
  border-radius: 8px;
  background: var(--glow);
}
```

```ts {#planet-systems read="code output"}
import {systems} from 'typerion:examples/exoplanets';
import {table} from 'typerion:view';

// Data from a Python notebook. Its function, warm_distance_au, stays in Python: only data crosses.
table(
  systems.slice(0, 5).map(system => ({
    star: system.host,
    planets: system.planets.length,
    'water from (au)': Number(system.inner_au.toFixed(3)),
    'to (au)': Number(system.outer_au.toFixed(3))
  }))
);
```

```bibtex {.references}
@misc{oeis,
  author = {{OEIS Foundation Inc.}},
  title = {The On-Line Encyclopedia of Integer Sequences},
  year = {2026},
  publisher = {OEIS Foundation Inc.},
  url = {https://oeis.org},
  license = {CC BY-SA 4.0}
}
```

```toml {.lock}
[npm]
d3-format = "3.1.3"
```
