# Python

A Python cell runs in Pyodide, in the reader's browser. Import Typerion's modules, other cells as
`cell.<name>`, and packages by name. A cell shares what its `__all__` lists, and `print` writes to the
cell's log. See `cells-and-values`.

## The modules

- `typerion.input`, imported as `ui` so `ui.date` never meets `datetime.date`: `slider`, `number`,
  `text`, `date`, `datetime`, `color`, `file`, `play`, `choice`, `multiselect`, `toggle` and `button`.
  Each takes keyword options and returns its value, and the cell runs again when the reader moves the
  control. See `inputs`.
- `typerion.view`: what a cell shows. A cell shows one face: a second `table`, `chart` or `svg` in the
  same cell is an error, so give each its own cell.
  - `chart(figure, alt=…, zoom=…, pick=…, label=…)` draws a Matplotlib, Altair or Plotly chart in the
    page's theme. `alt` names it for a screen reader, or its titles do. `pick` makes the chart an input,
    and `zoom=True` lets a reader zoom and pan a Matplotlib figure. See `charts`.
  - `table(frame, select=…, key=…)` shows a data frame or a list of dicts, and with `select`, `'one'`
    or `'many'`, returns the picks, as a frame of the same columns for a frame.
  - `svg(markup)` shows an SVG figure. `data-ink` on an element colors it from the theme.
- `typerion.<workspace>.<notebook>` imports another notebook's exports, such as
  `typerion.constants.math`.

A cell reads the web as plain Python does: `pandas.read_csv(url)`, `requests`, `urllib`, or
`await pyfetch(url)` from `pyodide.http`, since a cell may `await` at its top level. The server must let
other sites read it. See `files-and-data`.

A Python cell redraws by running again, so a clock or a slider suits steps a reader can follow. Smooth
motion belongs in a TypeScript view, which reads Python's values as data.

## A chart

A Matplotlib figure, in a cell of its own, made by that cell:

```python
import matplotlib.pyplot as plt
import numpy as np
import typerion.input as ui
from typerion.view import chart

frequency = ui.slider(min=1, max=5, value=2, step=1, label='Frequency')

x = np.linspace(0, 1, 200)
fig, ax = plt.subplots()
ax.plot(x, np.sin(2 * np.pi * frequency * x))
ax.set_title('A sine wave')
chart(fig, alt='A sine wave at the chosen frequency')
```

`chart(fig, alt=…)` is the recommended form because it gives the figure an accessible name and enables
Typerion's chart controls. Ordinary Matplotlib output also works: `plt.show()`, `fig.show()`, a figure
as the cell's last expression, a function returning a figure, and `display(fig)`. You do not need to
select a backend. New pyplot figures are shown when the cell finishes. They close automatically so
they do not leak into another cell. Several ordinary figures in one cell are stacked together. Use
separate cells with `chart(…)` when each needs its own data table, zoom or pick.

Once a figure nears the screen, each attempt to load and draw it has 30 seconds to finish. A chart
library that fails to load gets one fresh attempt. A recording keeps a per-cell drawing error rather
than treating successful Python execution as proof that its figure drew.

A recording also keeps a picture of the figure. It shows before Python and the chart library load.
The saved picture stays visible until the live figure is ready, including an early control change.

## A table a reader picks from

````markdown
---
typerion: 1
title: 'Planets'
---

```python {#picked read="code output"}
from typerion.view import table

planets = [{'name': 'Mercury', 'moons': 0}, {'name': 'Earth', 'moons': 1}, {'name': 'Mars', 'moons': 2}]
picked = table(planets, select='many', key='name')

__all__ = ['picked']
```
````
