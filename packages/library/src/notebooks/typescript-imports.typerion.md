---
typerion: 1
title: "TypeScript imports"
summary: "Connect controls to displays and reuse TypeScript values across cells and notebooks."
---

<!-- cell intro -->
Every cell on this page runs in your browser. Switch between light and dark with the moon button at
the top right, and the swatches below follow. Choose **Edit a copy** to change any of the code.

The swatches use the theme's color names from `INKS`. Draw with those names in SVG, a canvas or a
legend, and the figure follows the theme.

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

Move **amount** to fill the gauge, turn off **Fill the gauge** to dim it, or choose another **ink**.
Start **clock** to sweep the gray hand. **Random amount** moves the slider from code, and moving
**amount** stops the clock and sends the hand back to the top.

Each control is a signal: a value that can change. Read it with `.get()`, and `export` it so later
cells can use it. The drawing callback reads the signals itself, so the gauge redraws without
running the rest of the cell.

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

// Reset the hand whenever the reader moves the amount.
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

Pick **Today** and **Rest days** to reshape the week the charts below use. Today gets the
slider's amount, each day further away gets it divided by one more power of the golden ratio,
and rest days get zero.

This cell imports the gauge's controls with `cell:gauge` and the golden ratio from
`typerion:constants/math`. Imported objects and arrays are frozen, so copy one before you change it.

Where a cell reads a signal decides what runs again. Read it at the top level and the whole cell
reruns. Read it inside an `effect` or a drawing callback and only that part does. The `effect` here
counts how often `summary` changes, and reads its own count through `untrack` so that updating it
doesn't set it off again.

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

Each bar is one day of `week`, so it follows the gauge. The controls below the chart change it:

- **Amount band** dims the bars outside a range. **Daily goal** moves the dashed line.
- **Title** and **Notes** label the chart, and **Bar color** recolors it.
- **Week of** dates the bars from that week's Monday. **Away** outlines the days in its range.
- **Reminder** adds a date and time under the title, in your time zone.

With `{pick: 'x'}`, the chart is a control too. Click a bar, drag across several, or tick the
**Days** checkboxes, and the picks cell further down shows the days you chose.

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

This chart keeps a running total through the week. Drag across it, or set the dates below it, to
pick a span. Its axis holds dates, so the pick is a range of dates, where the bar chart's was a
list of day labels. Until you pick, the range covers the whole week.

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

Choose a text file with **upload** to count its lines. The file stays in your browser.
`file` returns a signal of the browser's `File`.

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

Select **Wednesday**, then move **amount**. The row stays selected as its numbers change, because
`key: 'day'` ties the selection to the day. With `select` set, `table` returns the selected rows.

The next cell gathers every pick on the page: `pickedDays` and `pickedAmount` from this table,
`chartDays` from the bar chart and `spanDays` from the running total. An empty table pick is no
rows. An empty chart pick is the whole axis.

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

Import an npm package by name. `d3-format` loads from esm.sh at the version the notebook's lock
pins, and writes the percentages beside these bars.

This cell reads `week` at the top level, so moving **amount** reruns it and replaces the whole
figure. The gauge, which draws from a callback, redraws in place.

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
## Read the page around a cell

A cell can also follow the page theme, your reduced-motion setting, whether its display is on
screen, and the display's size. Switch the theme, and the list below changes.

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
## Live values in text

Text can show any earlier export with `${cell.<name>.<export>}`. Write the cell's name in camel
case, so `star-colors` becomes `starColors`, and the export's name as it is.

Move **amount** or change **Today**: the slider is at ${cell.gauge.amount}% and today is
${cell.signals.weekday}, so the gauge reads "${cell.signals.summary}". Runs of the counting
effect so far: ${cell.signals.changes}.

Call `.get()` inside an expression to calculate with a value. The whole text cell then reruns when
it changes: twice the amount is ${cell.gauge.amount.get() * 2}.

Importing a constant doesn't cite it for you, so this page cites the golden ratio's source by hand
with `[@oeis]` [@oeis].

<!-- cell notebooks -->
## Import another notebook

`typerion:<workspace>/<notebook>` imports what another notebook's last code cell exports. Only the
cells those exports need run here.

[The colors of stars](/examples/stars) exports `computeGlowColor`, which turns a star's temperature
into the color it glows. Change a value in `KELVINS` to try your own.

The table after it imports `systems` from [Exoplanets](/examples/exoplanets), which is written in
Python. TypeScript receives Python and R exports as plain data, with no `.get()`. Their functions
stay in their own language.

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
