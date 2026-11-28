---
typerion: 1
title: "Python imports"
summary: "Connect controls to displays and reuse Python values across cells and notebooks."
preview: "dice"
---

<!-- cell intro -->
Use Python imports to connect controls to displays and reuse values from other cells or notebooks.
You need basic Python. Move **amount** below to change the gauge.
Choose **Edit a copy** to change the code.

## Controls and values

Import `typerion.input` as `ui` for controls and `svg` from `typerion.view` for an SVG display.
Each control returns its current value, not a signal that needs `.get()`.
Changing a control runs the cell again. The `__all__` list names the values shared with later cells.

Move **amount** to change the gauge, turn off **Fill the gauge** to dim it, or choose another
**ink**. The `data-ink` attributes make the SVG follow the page theme.

```python {#gauge read="code output"}
import math

import typerion.input as ui
from typerion.view import svg

SIZE = 200
RING_WIDTH = 18
RADIUS = SIZE / 2 - RING_WIDTH
# An SVG arc that starts and ends at one point draws nothing, so a full gauge stops just short.
FULLEST = 0.9999

# The `ui` alias avoids conflicts with names such as `datetime.date`.
amount = ui.slider(min=0, max=100, value=40, step=1, unit='%')
is_filled = ui.toggle(value=True, label='Fill the gauge')
ink = ui.choice(options=['blue', 'orange', 'green', 'red', 'violet'], value='blue')


def point(turns: float) -> tuple[float, float]:
    angle = turns * 2 * math.pi - math.pi / 2
    return SIZE / 2 + RADIUS * math.cos(angle), SIZE / 2 + RADIUS * math.sin(angle)


share = min(amount / 100, FULLEST)
start_x, start_y = point(0)
end_x, end_y = point(share)
is_long_way = 1 if share > 0.5 else 0

__all__ = ['amount', 'is_filled', 'ink']

# svg shows an SVG string as a figure. data-ink takes one of the theme's inks.
svg(f'''<svg viewBox="0 0 {SIZE} {SIZE}" width="240" role="img" aria-label="A gauge at {amount}%">
  <circle data-ink="grey" cx="{SIZE / 2}" cy="{SIZE / 2}" r="{RADIUS}" fill="none" stroke="currentColor"
    stroke-width="{RING_WIDTH}" opacity="0.15" />
  <text data-ink="{ink}" x="{SIZE / 2}" y="{SIZE / 2}" text-anchor="middle" dominant-baseline="central"
    font-size="36" fill="currentColor">{amount}%</text>
  <path data-ink="{ink}" d="M {start_x:.1f} {start_y:.1f} A {RADIUS} {RADIUS} 0 {is_long_way} 1 {end_x:.1f} {end_y:.1f}"
    fill="none" stroke="currentColor" stroke-width="{RING_WIDTH}" stroke-linecap="round"
    opacity="{1 if is_filled else 0.2}" />
</svg>''')
```

<!-- cell clock-control -->
`play` returns elapsed seconds. Start **seconds** to turn the clock's hand, then pause or restart it.
Each tick runs the Python cell again. For animation without rerunning the whole cell, use a
TypeScript drawing callback.

```python {#clock read="code output"}
import math

import typerion.input as ui
from typerion.view import svg

SECONDS = 10
SIZE = 120
HAND = 44

seconds = ui.play(duration=SECONDS, loop=True)

angle = seconds / SECONDS * 2 * math.pi - math.pi / 2
tip_x = SIZE / 2 + HAND * math.cos(angle)
tip_y = SIZE / 2 + HAND * math.sin(angle)

__all__ = []

svg(f'''<svg viewBox="0 0 {SIZE} {SIZE}" width="120" role="img" aria-label="A clock at {seconds:.0f} seconds">
  <circle data-ink="grey" cx="{SIZE / 2}" cy="{SIZE / 2}" r="{HAND + 8}" fill="none" stroke="currentColor" stroke-width="2" />
  <line data-ink="grey" x1="{SIZE / 2}" y1="{SIZE / 2}" x2="{tip_x:.1f}" y2="{tip_y:.1f}"
    stroke="currentColor" stroke-width="3" stroke-linecap="round" />
</svg>''')
```

<!-- cell button-control -->
`button` returns a count of presses, starting at zero. Press **Roll the die** to generate a face.
The count seeds the random generator, so rerunning with the same count produces the same face.
A new press can still produce the previous face.

```python {#dice read="code output"}
import random

import typerion.input as ui
from typerion.view import svg

SIZE = 120
SPACING = 30
# Where each face's pips sit, as columns and rows from -1 to 1.
PIPS = {
    1: [(0, 0)],
    2: [(-1, -1), (1, 1)],
    3: [(-1, -1), (0, 0), (1, 1)],
    4: [(-1, -1), (1, -1), (-1, 1), (1, 1)],
    5: [(-1, -1), (1, -1), (0, 0), (-1, 1), (1, 1)],
    6: [(-1, -1), (1, -1), (-1, 0), (1, 0), (-1, 1), (1, 1)],
}

rolls = ui.button(label='Roll the die')

face = random.Random(rolls).randint(1, 6)
pips = ''.join(
    f'<circle cx="{SIZE / 2 + column * SPACING}" cy="{SIZE / 2 + row * SPACING}" r="9" fill="currentColor" />'
    for column, row in PIPS[face]
)

__all__ = []

svg(f'''<svg viewBox="0 0 {SIZE} {SIZE}" width="120" role="img" aria-label="A die showing {face}, roll {rolls}">
  <rect data-ink="grey" x="4" y="4" width="{SIZE - 8}" height="{SIZE - 8}" rx="18" fill="none" stroke="currentColor" stroke-width="3" />
  <g data-ink="blue">{pips}</g>
</svg>''')
```

<!-- cell rules -->
## Import earlier cells

Import an earlier cell's shared values with `from cell.<name> import ...`.
Replace dashes in the cell name with underscores. This example reads `amount` and `is_filled`
from `cell.gauge`. `GOLDEN_RATIO` comes from the constants set `typerion.constants.math`.

Python imports receive private, writable copies of supported native data.
Changing a copied list, NumPy array or pandas frame does not change the cell that produced it.
Functions, general classes and other stateful objects are not copied.

Choose **Today** and **Rest days** to change the week used by the charts below.
Today gets the slider's amount. Each day farther from today divides that amount by another power
of `GOLDEN_RATIO`, then rounds it. Rest days get zero.
The `Day` type hint describes the rows that a later TypeScript cell reads.

```python {#week read="code output"}
from typing import TypedDict

import typerion.input as ui
from typerion.constants.math import GOLDEN_RATIO
from cell.gauge import amount, is_filled

WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

# Seven choices appear as a menu rather than a row of buttons.
today = ui.choice(options=WEEKDAYS, value='Wednesday', label='Today')
# An empty choice means no rest days.
rest_days = ui.multiselect(options=WEEKDAYS, value=['Saturday', 'Sunday'], label='Rest days')


# A TypedDict hint types the value for a TypeScript cell that imports it.
class Day(TypedDict):
    day: str
    amount: int


week: list[Day] = [
    {'day': day, 'amount': 0 if day in rest_days else round(amount / GOLDEN_RATIO ** abs(index - WEEKDAYS.index(today)))}
    for index, day in enumerate(WEEKDAYS)
]
summary: str = f'{amount}% filled' if is_filled else 'an empty gauge'

# print writes to the cell's log.
print(f'φ is {GOLDEN_RATIO:.6f}')

__all__ = ['today', 'week', 'summary']
```

<!-- cell chart-controls -->
## Controls that change a chart

The bar chart reads `week` and uses Altair to draw each day's amount with `typerion.view.chart`.
The dashed line marks the daily goal. Bars outside **Amount band** are dimmed, and days in
**Away** appear as outlines.

Try the controls in groups:

- Change **Amount band** or **Daily goal** to compare the amounts with a range or target.
- Change **Title** or add **Notes** below the day labels. **Bar color** changes the bars' color.
- Set **Week of** to date the bars from that week's Monday. **Away** outlines days in its chosen range.
- Set **Reminder** to show a date and time below the title, using your local time.

With `pick='x'`, `chart` also returns the chosen categories.
Click a bar, drag across several, or use the **Days** checkboxes. The `picks` cell below reads the result.

```python {#entry read="code output"}
from datetime import timedelta

import altair as alt
import typerion.input as ui
from typerion.view import chart
from cell.week import week

# The range stays ordered from low to high. Type a bound for an exact value.
band = ui.slider(min=0, max=100, value=(20, 60), step=1, unit='%', label='Amount band')

goal = ui.number(value=20, min=0, unit='%', label='Daily goal')

# Text changes take effect after typing pauses.
title = ui.text(value='The week', placeholder='Name the week', label='Title')
notes = ui.text(value='', lines=3, placeholder='A caption for the chart', label='Notes')

# A calendar day is a `datetime` at midnight UTC.
start = ui.date(value='2026-10-26', label='Week of')

# The date range includes both endpoints, ordered from start to end.
away = ui.date(value=('2026-10-27', '2026-10-28'), label='Away')

# A local date and time is a `datetime` with the reader's time zone.
reminder = ui.datetime(value='2026-10-29T09:00', label='Reminder')

bar_color = ui.color(value='#4682b4', label='Bar color')

low, high = band
away_from, away_to = away
monday = start - timedelta(days=start.weekday())
days = [
    {
        'date': f"{day['day'][:3]} {(monday + timedelta(days=index)).day}",
        'amount': day['amount'],
        'is_in_band': low <= day['amount'] <= high,
        'is_away': away_from <= monday + timedelta(days=index) <= away_to,
    }
    for index, day in enumerate(week)
]
# Format the reminder in its local time zone.
when = f'{reminder:%a} {reminder.day}, {reminder:%H:%M}'
reached = sum(day['amount'] >= goal for day in week)
caption = notes.strip()

bars = alt.Chart().mark_bar(color=bar_color, stroke=bar_color).encode(
    # An explicit order keeps Altair from sorting the day labels alphabetically.
    x=alt.X('date:O', sort=[str(day['date']) for day in days], axis=alt.Axis(titleFontWeight='normal', titleAnchor='start'), title=caption.split('\n') if caption else None),
    y=alt.Y('amount:Q', title='Amount (%)'),
    opacity=alt.condition('datum.is_in_band', alt.value(1), alt.value(0.25)),
    fillOpacity=alt.condition('datum.is_away', alt.value(0), alt.value(1)),
    strokeWidth=alt.condition('datum.is_away', alt.value(1.5), alt.value(0)),
)
rule = alt.Chart().mark_rule(strokeDash=[4, 3]).encode(y=alt.datum(goal))
day_pick = chart(alt.layer(bars, rule, data=alt.Data(values=days)).properties(
    description='Daily amounts, with bars outside the chosen range dimmed and a dashed goal line',
    title=alt.TitleParams(title, subtitle=[f'{reached} of {len(days)} days reach the {goal:g}% goal', f'Reminder {when}']),
    width='container',
), pick='x', label='Days')

__all__ = ['band', 'goal', 'title', 'notes', 'start', 'away', 'reminder', 'bar_color', 'day_pick']
```

<!-- cell date-picks -->
## Pick a date range

The running-total chart adds each day's amount to the days before it. Its time axis returns a
date range rather than category labels. Drag across the chart or set the dates in the control below it.
Compare `span_days` in the `picks` cell with `chart_days`, the bar chart's category labels.
With no range picked, the result spans the whole week.

```python {#running read="code output"}
import altair as alt
from datetime import timedelta
from itertools import accumulate
from typerion.view import chart
from cell.week import week
from cell.entry import start

monday = start - timedelta(days=start.weekday())
totals = list(accumulate(day['amount'] for day in week))
rows = [
    {'date': (monday + timedelta(days=index)).isoformat(), 'total': total}
    for index, total in enumerate(totals)
]

span = chart(alt.Chart(alt.Data(values=rows)).mark_area(line=True, opacity=0.4).encode(
    x=alt.X('date:T', title='Day', axis=alt.Axis(format='%a %d', tickCount=7)),
    y=alt.Y('total:Q', title='Running total (%)'),
).properties(description='The running total through the week', height=120, width='container'), pick='x')

__all__ = ['span']
```

<!-- cell reader-file -->
## Read a file

Choose a small text file with **upload** and check its line count below.
`ui.file` returns a path-like file that `open` can read, or `None` before you choose one.
An empty file also has zero lines. The chosen file stays in your browser.

```python {#upload read="code output"}
import typerion.input as ui

upload = ui.file(accept=['.txt', '.csv', '.md'])

lines = 0 if upload is None else len(open(upload).read().splitlines())

__all__ = ['lines']
```

<!-- cell upload-lines -->
Lines in the file: ${cell.upload.lines}.

<!-- cell table-picks -->
## Pick table rows

Polars turns the week's rows into a data frame. `table` displays it and, with `select='many'`,
returns the selected rows as another Polars frame with the same columns.

Select **Wednesday**, then move **amount**. The `day` key keeps the selection on Wednesday as
its amount changes. The next cell reads both the table and chart picks: look at `picked_days`
and `picked_amount` for the table, `chart_days` for the bars, and `span_days` for the date range.
An empty table pick means no rows. An unselected chart axis means its whole extent.

```python {#table read="code output"}
import polars as pl
from typerion.view import table
from cell.week import week

frame = pl.DataFrame(week).with_columns(share=pl.col('amount') / 100)

picked = table(frame, select='many', key='day')

__all__ = ['frame', 'picked']
```

```python {#picks read="code output"}
from cell.table import picked
from cell.entry import day_pick
from cell.running import span

# The picks are a Polars frame of the table's own columns, empty until the reader picks a day.
picked_days = picked['day'].to_list()
picked_amount = picked['amount'].sum()

# Category picks contain labels. Time-axis picks contain dates.
chart_days = day_pick.categories or []
span_days = [day.isoformat() for day in span.range or ()]

__all__ = ['picked_days', 'picked_amount', 'chart_days', 'span_days']
```

<!-- cell packages -->
## Import a package

Packages load when a cell imports them. Polars and Altair use Pyodide's browser builds.
Pint installs from a pure-Python wheel on PyPI. This notebook's lock pins its version.

This cell converts the gauge's share of a two-liter bottle into cups. Move **amount** and check
`volume`, which also appears in the text below.

```python {#units read="code output"}
import pint
from cell.gauge import amount

units = pint.UnitRegistry()
bottle = amount / 100 * 2 * units.litre
volume = f'{bottle.to(units.cup):.1f}'

__all__ = ['volume']
```

<!-- cell language-bridge -->
## Share data across languages

TypeScript imports Python data with the same `cell:<name>` syntax it uses for TypeScript cells.
The `week` rows arrive as plain data, typed from the Python hints, so this cell needs no `.get()`.
It finds the day with the largest amount and runs again when the Python week changes.
Python functions stay in Python. Share their results as data for another language.

```ts {#busiest read="code output"}
import {week} from 'cell:week';

// Python type hints describe the imported rows for the TypeScript checker.
export const busiest = week.reduce((best, day) => (day.amount > best.amount ? day : best));
```

<!-- cell text -->
## Live values in text

A text cell needs no imports. The expression `${cell.<name>.<export>}` reads an earlier export.
Write the cell name in camel case and leave the export's name unchanged.
The live values below update when their source values change.

Move **amount** or change **Today**: the slider is at ${cell.gauge.amount}% and today is
${cell.week.today}, so the summary is "${cell.week.summary}". The busiest day is
${cell.busiest.busiest.day}, and the gauge's share of a 2 L bottle is ${cell.units.volume}.

Write a citation as `[@oeis]` to cite the notebook's own source list [@oeis].

<!-- cell notebooks -->
## Import another notebook

Import another notebook's exports cell, its last code cell, with
`typerion.<workspace>.<notebook>`. Only the cells needed by those exports run with the import.

[The colors of stars](/examples/stars) is written in TypeScript. Python can read its data,
including the measured temperature for Rigel, while its TypeScript functions stay in TypeScript.

[Exoplanets](/examples/exoplanets) exports the Python function `warm_distance_au`.
The final table calls it with data imported from the stars notebook.
It estimates a distance for each of the six brightest named stars in that catalog, using apparent magnitude
for the ranking. The calculation converts absolute magnitude to luminosity relative to the Sun.

These distances use the exoplanets notebook's simplified temperature model, which leaves out atmospheres.
They do not identify habitable planets. Change `EARTH_KELVIN` to compare another target temperature.

```python {#rigel read="code output"}
from typerion.examples.stars import measuredByName

# The imported type lists the catalog keys, so the checker can flag a misspelled name.
rigel_kelvin = measuredByName['Rigel']['kelvin']
print(f'Rigel measures {rigel_kelvin:,.0f} K.')
```

```python {#earth-warm read="code output"}
from typerion.examples.exoplanets import warm_distance_au
from typerion.examples.stars import stars
from typerion.view import table

# Convert absolute magnitude to luminosity relative to the Sun.
SUN_MAGNITUDE = 4.83
EARTH_KELVIN = 288

brightest = sorted((star for star in stars if star['name']), key=lambda star: star['apparentMagnitude'])[:6]
table([
    {
        'star': star['name'],
        'kelvin': round(star['kelvin']),
        'as warm as the Earth at (au)': round(
            warm_distance_au(10 ** ((SUN_MAGNITUDE - star['absoluteMagnitude']) / 2.5), EARTH_KELVIN), 1
        ),
    }
    for star in brightest
])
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
[pypi]
pint = {version = "0.26.2", sha256 = "c94124cdb19baa1a84bb65c8bb9a620a9636b9b9cd80f32f30ad7ff795ea2eb8"}

[resolved.pypi]
flexcache = {version = "0.3", sha256 = "d43c9fea82336af6e0115e308d9d33a185390b8346a017564611f1466dcd2e32"}
flexparser = {version = "0.4", sha256 = "3738b456192dcb3e15620f324c447721023c0293f6af9955b481e91d00179846"}
pint = {version = "0.26.2", sha256 = "c94124cdb19baa1a84bb65c8bb9a620a9636b9b9cd80f32f30ad7ff795ea2eb8", root = true, closure_sha256 = "126799072afd62bb62a351cd10a63c5f7e887f431c938eb456dc9dda72b2a507"}
platformdirs = {version = "4.9.4", sha256 = "1de70d009fc1521dada980ea569604573b6dbf3bc2cd24bbf4a99a2e0da5ce1d"}
typing-extensions = {version = "4.15.0", sha256 = "4fec68770a05408e668a4fa53d6bf4f0f684b9dacf820c7c5d6e97d3ad225e29"}
```
