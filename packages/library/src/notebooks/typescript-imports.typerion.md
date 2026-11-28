---
typerion: 1
title: "TypeScript imports"
summary: "Connect controls to displays and reuse TypeScript values across cells and notebooks."
---

<!-- cell intro -->
Use TypeScript imports to connect controls to displays and reuse values from other cells or notebooks.
You need basic TypeScript. Change the page theme to see the color swatches below update.
Choose **Edit a copy** to change the code.

The first cell imports `INKS`, the theme's color names, and `view`, the element marked `data-view`
in its HTML. The same names work in SVG, canvas drawings and legends.

```ts {#inks read="code output"}
import {caption, INKS, view} from 'typerion:view';

// Use theme color names so the swatches follow the page theme.
for (const ink of INKS) {
  const swatch = document.createElement('li');
  swatch.dataset.ink = ink;
  swatch.textContent = ink;
  view.append(swatch);
}

caption('Six colors from the current page theme.');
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
  line-height: 0.9375rem;
}
li::before {
  content: '';
  height: 44px;
  border-radius: 8px;
  background: currentColor;
}
```

<!-- cell controls -->
## Controls and values

Each control from `typerion:input` returns a signal, whose value can change. Read its current
value with `.get()`. Use `export` to share the signal with later cells.

Move **amount** to change the gauge, turn off **Fill the gauge** to dim it, or choose another
**ink**. Start **clock** to turn the hand. **Random amount** sets the slider from code.
Changing **amount** also stops the clock and returns the hand to its starting position.

The HTML block gives `canvas` its `<canvas data-view>` element. Reading signals inside the drawing
callback lets the gauge redraw without running the whole cell.

```ts {#gauge read="code output"}
import {button, choice, play, slider, toggle} from 'typerion:input';
import {effect, signal} from 'typerion:signal';
import {canvas, caption, INKS, legend, readout} from 'typerion:view';

const CLOCK_SECONDS = 10;
const RING_WIDTH = 28;

// The step sets the slider's precision and the decimal places shown in live text values.
export const amount = slider({min: 0, max: 100, value: 40, step: 0.01, unit: '%'});

export const isFilled = toggle({value: true, label: 'Fill the gauge'});

// Reserve gray for the clock hand.
export const ink = choice({options: INKS.filter(name => name !== 'grey'), value: 'blue'});

// Loop after ten seconds.
export const clock = play({label: 'clock', duration: CLOCK_SECONDS, loop: true});

// A button starts at zero presses. Wait for a press before changing the slider.
export const roll = button({label: 'Random amount'});
effect(() => {
  if (roll.get() > 0) {
    amount.set(1 + Math.floor(Math.random() * 100));
  }
});

caption('The gauge shows amount. The gray hand turns while the clock plays.');
const words = signal('');
readout(words);

effect(() => legend([{ink: ink.get(), label: 'the gauge'}, {ink: 'grey', label: 'the hand'}]));

// Hold the hand still while the reader adjusts the amount.
effect(() => {
  amount.get();
  clock.stop();
});

// The callback also redraws on resize and theme changes.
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

Import an earlier cell's exports with `cell:<name>`. This example imports `amount` and `isFilled`
from `cell:gauge`, then uses `computed` to derive a summary and a week of amounts.
`GOLDEN_RATIO` comes from the constants set `typerion:constants/math`.

Shared plain objects and arrays are frozen. Make a copy before changing them.
Signals remain live through methods such as `.get()` and `.set()`. Other stateful objects are not frozen.

Choose **Today** and **Rest days** to change the week used by the charts below.
Today gets the slider's amount. Each day farther from today divides that amount by another power
of `GOLDEN_RATIO`, then rounds it. Rest days get zero.

Reading a signal at the top level makes the whole cell run again when it changes.
Reading it inside an `effect` or drawing callback updates only that part.
Here, `effect` counts summary changes in `changes`. The count uses `untrack` so updating it does not
trigger the same effect again.

```ts {#signals read="code output"}
import {choice, multiselect} from 'typerion:input';
import {GOLDEN_RATIO} from 'typerion:constants/math';
import {computed, effect, signal, untrack} from 'typerion:signal';
import {amount, isFilled} from 'cell:gauge';

export const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const;

// Seven choices appear as a menu rather than a row of buttons.
export const weekday = choice({label: 'Today', options: WEEKDAYS, value: 'Wednesday'});

// An empty choice means no rest days. Values keep the options' order.
export const restDays = multiselect({label: 'Rest days', options: WEEKDAYS, value: ['Saturday', 'Sunday']});

export const changes = signal(0);

export const summary = computed(() => (isFilled.get() ? `${amount.get()}% filled` : 'an empty gauge'));

export const week = computed(() => {
  const today = WEEKDAYS.indexOf(weekday.get());
  const rest = restDays.get();
  return WEEKDAYS.map((day, index) => ({
    day,
    amount: rest.includes(day) ? 0 : Math.round(amount.get() / GOLDEN_RATIO ** Math.abs(index - today))
  }));
});

effect(() => {
  summary.get();
  changes.set(untrack(() => changes.get()) + 1);
});
```

<!-- cell chart-controls -->
## Controls that change a chart

The bar chart reads `week` and draws each day's amount with `chart` from `typerion:view`.
The dashed line marks the daily goal. Bars outside **Amount band** are dimmed, and days in
**Away** appear as outlines.

Try the controls in groups:

- Change **Amount band** or **Daily goal** to compare the amounts with a range or target.
- Change **Title** or add **Notes** below the day labels. **Bar color** changes the bars' color.
- Set **Week of** to date the bars from that week's Monday. **Away** outlines days in its chosen range.
- Set **Reminder** to show a date and time below the title, using your local time.

With `{pick: 'x'}`, `chart` also returns a signal of the chosen categories.
Click a bar, drag across several, or use the **Days** checkboxes. The `picks` cell below reads the result.

```ts {#entry read="code output"}
import {color, date, datetime, number, slider, text} from 'typerion:input';
import {chart} from 'typerion:view';
import {week} from 'cell:signals';

const DAY_MS = 86_400_000;

// The range stays ordered from low to high. Type a bound for an exact value.
export const band = slider({label: 'Amount band', min: 0, max: 100, value: [20, 60], step: 1, unit: '%'});

export const goal = number({label: 'Daily goal', value: 20, min: 0, unit: '%'});

// Text changes take effect after typing pauses.
export const title = text({label: 'Title', value: 'The week', placeholder: 'Name the week'});
export const notes = text({label: 'Notes', value: '', lines: 3, placeholder: 'A caption for the chart'});

// A calendar day is a `Date` at midnight UTC.
export const start = date({label: 'Week of', value: '2026-10-26'});

// The date range includes both endpoints, ordered from start to end.
export const away = date({label: 'Away', value: ['2026-10-27', '2026-10-28']});

// A local date and time uses the reader's time zone.
export const reminder = datetime({label: 'Reminder', value: '2026-10-29T09:00'});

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

export const dayPick = chart(
  {
  $schema: 'https://vega.github.io/schema/vega-lite/v6.json',
  description: 'Daily amounts, with bars outside the chosen range dimmed and a dashed goal line',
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

The running-total chart adds each day's amount to the days before it. Its time axis returns a
date range rather than category labels. Drag across the chart or set the dates in the control below it.
Compare `spanDays` in the `picks` cell with `chartDays`, the bar chart's category labels.
With no range picked, the result spans the whole week.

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

Choose a small text file with **upload** and check its line count below.
`file` returns a signal containing a browser `File`. `isEmpty` lets this example show zero before you choose one.
An empty file also has zero lines. The chosen file stays in your browser.

```ts {#upload read="code output"}
import {file} from 'typerion:input';

// Reading `.get()` before a file is chosen waits for a file. Check `isEmpty` to show zero instead.
export const upload = file({accept: ['.txt', '.csv', '.md']});

// Ignore the empty segment after a final line break.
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
An empty table pick means no rows. An unselected chart axis means its whole extent.

```ts {#table read="code output"}
import {table} from 'typerion:view';
import {week} from 'cell:signals';

export const picked = table(week.get(), {select: 'many', key: 'day'});
```

```ts {#picks read="code output"}
import {picked} from 'cell:table';
import {dayPick} from 'cell:entry';
import {span} from 'cell:running';

// Reading at the top level reruns this cell when the table pick changes.
const days = picked.get();
export const pickedDays = days.map(({day}) => day);
export const pickedAmount = days.reduce((sum, {amount}) => sum + amount, 0);

// Category picks contain labels. Time-axis picks contain dates.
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

const days = week.get();

const rows = days.map(({day, amount: share}, index) => `<g data-ink="${ink.get()}" transform="translate(0 ${index * ROW_HEIGHT})">
  <text y="${BAR_HEIGHT / 2}" dominant-baseline="middle" font-size="8" fill="currentColor">${day.slice(0, 3)}</text>
  <rect x="${LABEL_WIDTH}" width="${Math.max(share, 1)}" height="${BAR_HEIGHT}" rx="5" fill="currentColor" />
  <text x="${LABEL_WIDTH + Math.max(share, 1) + 3}" y="${BAR_HEIGHT / 2}" dominant-baseline="middle" font-size="8" fill="currentColor">${formatShare(share / 100)}</text>
</g>`);

// Named theme colors also apply inside SVG.
svg(`<svg viewBox="0 0 ${LABEL_WIDTH + BAR_WIDTH + 30} ${days.length * ROW_HEIGHT}" width="480" role="img" aria-label="The week, today at ${amount.get()}%">
${rows.join('\n')}
</svg>`);
```

<!-- cell view-environment -->
### Read the view's environment

Scroll this display into view, then change the page theme. Its `effect` reads the environment
signals from `typerion:view`: the theme, reduced-motion preference, visibility and view size.
It updates the `data-view` element when those signals change.

```ts {#environment read="code output"}
import {effect} from 'typerion:signal';
import {reducedMotion, size, theme, view, visible} from 'typerion:view';

// Scroll this display into view before inspecting its size.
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
  line-height: 1.125rem;
}
dt {
  color: var(--ink-grey);
}
dd {
  margin: 0;
}
```

<!-- cell text -->
## Share data across languages

TypeScript reads Python and R exports as plain data, not signals that need `.get()`.
Functions and models stay in their own language. The final table imports Python data from
[Exoplanets](/examples/exoplanets) and displays five planetary systems.

## Live values in text

A text cell needs no imports. The expression `${cell.<name>.<export>}` reads an earlier export.
Write the cell name in camel case and leave the export's name unchanged.
For example, `star-colors` becomes `starColors`.

A live value that reads a signal follows its changes. Move **amount** or change **Today**:
the slider is at ${cell.gauge.amount}% and today is ${cell.signals.weekday}.
The summary is "${cell.signals.summary}". The effect's run count is ${cell.signals.changes}.

Calling `.get()` inside an expression makes the whole text cell run again when that signal changes.
Twice the amount is ${cell.gauge.amount.get() * 2}.

Write a citation as `[@oeis]` to cite the notebook's own source list [@oeis]. Importing `GOLDEN_RATIO`
does not add that source to this notebook's list.

<!-- cell notebooks -->
## Import another notebook

Import another notebook's exports cell, its last code cell, with `typerion:<workspace>/<notebook>`.
Only the cells needed by those exports run with the import.

[The colors of stars](/examples/stars) exports `computeGlowColor`, a TypeScript function that
computes a glow color for a temperature. Change a value in `KELVINS` to try it here.

The final table reads `systems` from [Exoplanets](/examples/exoplanets).
The notebook import syntax is the same for that Python data.

```ts {#star-colors read="code output"}
import {computeGlowColor} from 'typerion:examples/stars';
import {caption, view} from 'typerion:view';

const KELVINS = [3000, 4500, 5800, 7500, 10000, 20000];

for (const kelvin of KELVINS) {
  const swatch = document.createElement('li');
  swatch.style.setProperty('--glow', computeGlowColor(kelvin));
  swatch.textContent = `${kelvin.toLocaleString('en-US')} K`;
  view.append(swatch);
}

caption('Approximate glow colors at six temperatures, using the stars notebook’s model.');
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
  line-height: 0.9375rem;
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

// Python data crosses languages. Its `warm_distance_au` function stays in Python.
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
