# Cells and values

A cell is a module with a unique name. It shares values only by exporting them, and a later cell
imports them by the cell's name. A cell imports only from cells above it. Values cross languages as
data: numbers, strings, booleans, dates, lists, records and tables. A function or a model stays in its
own language.

- **Missing values.** A present but missing value is `null` in TypeScript: a blank in a data cell,
  SQL `NULL`, Python `None` or R `NA`. Nullable columns are `T | null`. `undefined` means an absent
  optional value. Use `??` for a default that handles either. An empty checkbox is `false`.
- **Calendar days.** A day stays Python `datetime.date`, R `Date` and SQL `DATE`. In TypeScript it is
  a `Date` at UTC midnight with a calendar-day marker, and Typerion formats it in UTC. To format one
  yourself, use UTC accessors or `toISOString().slice(0, 10)`, not local `Date` getters. A plain
  `new Date(...)` is a timestamp, even at midnight.
- **Timestamps.** One without a zone crosses as UTC. A zoned one keeps its instant, in UTC, but not
  its zone name. Precision stops at JavaScript's milliseconds.
- **Times of day.** SQL `TIME` and Python `datetime.time` reach TypeScript as
  `{__typerionTime: "HH:MM:SS"}`, with fractional seconds when present. R has no base time-of-day
  type and gets the time as text.

## How cells run

Opening a notebook starts a run. An article may wait to run cells farther down until you reach them.

In Edit:

- Run or ⌘/Ctrl+Enter runs this cell.
- Shift+Enter runs a code cell and moves to the next cell, opening a text cell for editing. In the
  last cell, it adds an empty code cell in the same language and focuses it. Left empty, that cell
  adds nothing to the reader's page. In a text cell, Shift+Enter inserts a newline.
- Run all or ⌘/Ctrl+Shift+Enter runs every cell.
- On a phone, these shortcuts need a hardware keyboard.

A code edit waits for a run and marks its output “Code changed”. Opening Preview also runs pending
edits. Data-grid edits run automatically.

Running a cell also reruns, in dependency order, every cell that imports from it, directly or through
other cells. Inputs that changed or never ran run first. Unchanged inputs and unrelated cells keep
their results.

Changing a control reruns the cells that read its signal at the top level, then the cells that import
from them. In TypeScript, a read inside an effect or drawing reruns only that part. A Python, R or Lua
control reruns its own cell. Imported signals arrive in Python, R, Lua and SQL as current values. If
a cell is still running when a control changes, it finishes, then reruns once with the latest inputs.

When a cell can't run, its previous result stays visible, marked “Output · Previous result”, and its
status says why. A reader page keeps the previous result while it updates, with a quiet sweep for a
longer wait. In Edit, a changed input is named above the result, such as “Output · days changed”.

## Imported values

A shared value belongs to the cell that made it, and an importing cell can't change it:

- **TypeScript** deeply freezes shared plain objects and arrays, including data-cell and SQL rows and
  data converted from Python, R and Lua. Controls and signals stay live through their methods: replace
  a value with `.set()` rather than changing what `.get()` returns. Data your cell builds stays
  writable while it runs.
- **Python** gives each importing cell private, writable copies of built-in dicts, lists, sets,
  tuples, frozensets and bytearrays, NumPy element data, pandas DataFrame and Series data, and
  dataclasses with ordinary fields. Nested data is copied too, including pandas object-column
  contents, ordinary axes and attributes. Repeated references stay aliases within one cell's run.
  Distinct NumPy views become independent arrays.
- **R**'s ordinary vectors, lists and data frames copy on modify.
- **SQL** inputs are private materialized tables.

This protects data, not every kind of state. These are not frozen or copied, so changing one can still
change the producer, even through a copied frame or container:

- TypeScript typed arrays, `Map`, `Set`, `Date`, class instances, functions, page elements, `File`,
  `Blob`, objects with getters or setters, and objects that reject inspection or freezing.
- Python functions and their closures, general classes and models, container subclasses, modules,
  generators, open files, Polars objects, other library types and native resources. Also custom
  pandas extension dtypes, extension-array internals such as categorical labels and sparse indices,
  and NumPy dtype metadata.
- R environments, R6 objects, data.table reference writes and external pointers.
- SQL session state.

Controls and chart picks keep their live behavior.

Large data has limits:

- TypeScript protects at most 100,000 plain objects and arrays, with 500,000 own properties, in what
  a cell shares in one run. A larger result fails and asks you to share less.
- A Python cell copies at most 100,000 containers, 500,000 items and 128 MiB of native buffers in
  one run. Numeric arrays and frames copy their buffers without visiting each scalar. A larger or
  deeply nested import fails and asks for a smaller or shallower result. Each importing cell makes
  its own copies.

## TypeScript

`export` a value, and `import {x} from 'cell:<name>'` in a later cell. A signal read at the top level
runs the whole cell again when it changes. Read inside an `effect` or a drawing, only that part runs
again. A Python, R or Lua value is plain data, not a signal, so read it without `.get()`.

````markdown
---
typerion: 1
title: 'Signals'
---

```ts {#gauge}
import {slider} from 'typerion:input';

export const amount = slider({label: 'Amount', min: 0, max: 100, value: 40, step: 1});
```

```ts {#doubled read="code output"}
import {amount} from 'cell:gauge';
import {computed} from 'typerion:signal';

export const doubled = computed(() => amount.get() * 2);
```
````

## Python

A cell shares what its `__all__` lists. Another imports it as `from cell.<name> import x`, with the
cell's dashes as underscores. TypeScript reads the value typed as Python's checker infers it: text,
numbers, booleans, and lists and dicts of them. A class the notebook defines, such as a `TypedDict`,
reaches TypeScript as `unknown`. Another Python cell keeps native types, and other languages get a
data frame's rows. A TypeScript signal arrives as its current value, and the cell runs again when it
changes.

Write `__all__` as a literal list or tuple, on one line or several, even beside other statements
after a semicolon. The checker follows reassignment, literal concatenation, `+=`, `append` and
`extend`. If code computes the names, the checker says it
can't determine the exports.

````markdown
---
typerion: 1
title: 'Python values'
---

```ts {#gauge}
import {slider} from 'typerion:input';

export const amount = slider({label: 'Amount', min: 0, max: 100, value: 40, step: 1});
```

```python {#week}
from cell.gauge import amount

days = ['Mon', 'Tue', 'Wed']
busiest = max(days, key=len)
level = amount

__all__ = ['days', 'busiest', 'level']
```

```ts {#shout read="code output"}
import {busiest, days} from 'cell:week';

export const shout = `${busiest.toUpperCase()} of ${days.length} days`;
```
````

## R

A cell shares each name marked `#' @export` above it. Another R cell reads it as
`cell.<name>::<export>`, with the cell's dashes as underscores, and gets functions and models whole.
A data frame reaches TypeScript as rows.

````markdown
---
typerion: 1
title: 'R values'
---

```r {#by-day}
#' @export
days <- data.frame(day = c("Mon", "Tue", "Wed"), count = c(3, 5, 2))

#' @export
scale_up <- function(x) x * 2
```

```r {#scaled}
#' @export
scaled <- cell.by_day::scale_up(cell.by_day::days$count)
```
````

## Text

A text cell reads the exports of any cell above it as `${cell.<name>.<export>}`. Only the cell's name
turns to camel case, so a Python cell `by-day`'s `day_count` reads as `${cell.byDay.day_count}`.
A live-value expression given a signal follows it.

````markdown
---
typerion: 1
title: 'Values in text'
---

```ts {#gauge}
import {slider} from 'typerion:input';

export const amount = slider({label: 'Amount', min: 0, max: 100, value: 40, step: 1});
```

<!-- cell reading -->

The gauge is at ${cell.gauge.amount}%.
````

## SQL

A SQL cell names another cell's table as `cell.<name>`, with the cell's dashes as underscores, or an
exported array of objects as `cell.<name>.<export>`, and a value as the parameter
`$cell.<name>.<value>`. Its result is a table the next cells read, exported as `rows`: TypeScript reads
it as `import {rows} from 'cell:by-target'`. TypeScript types those rows by the columns of the cell's
last run, which Typerion writes as `columns=`. Until the cell has run, they are `unknown`. A data cell
exports `rows` too. With a key column it also exports `byKey`, each row by its key, and the same
lookup named for the column, such as `byName`.

````markdown
---
typerion: 1
title: 'SQL values'
---

```csv {#missions}
target,launched
Mars,2020
Moon,1969
Mars,1996
```

```ts {#since}
import {slider} from 'typerion:input';

export const since = slider({label: 'Since', min: 1960, max: 2030, value: 1990, step: 1});
```

```sql {#by-target}
select target, count(*) as missions
from cell.missions
where launched > $cell.since.since
group by target
```

```ts {#targets read="code output"}
import {rows} from 'cell:by-target';

export const targets = rows.length;
```
````

## Lua

A Lua cell returns a table to share its fields with later cells.
Use `require("cell.<name>")` to read the table returned by another cell.
Plain data can cross languages. See `lua` for controls, charts and tables.

## Other notebooks

Import another notebook’s last code cell by its path, whatever language that cell is in:

- TypeScript: `typerion:<workspace>/<notebook>`.
- Python or Lua: `typerion.<workspace>.<notebook>`.
- R: `typerion.<workspace>.<notebook>::`.

Python and R write a path's dashes as underscores, and a person's notebook `typerion:@milo/my-data`
as `typerion.handle.milo.my_data`. The constants sets, such as `typerion:constants/math`, work the
same way. The lock pins each imported notebook to the published version it was first checked
against. A value from a TypeScript exports cell is untyped in a Python or R cell, and a TypeScript
function stays with TypeScript cells.

````markdown
---
typerion: 1
title: 'The golden ratio'
---

```ts {#ratio read="code output"}
import {GOLDEN_RATIO} from 'typerion:constants/math';

export const squared = GOLDEN_RATIO * GOLDEN_RATIO;
```

```python {#check}
from typerion.constants.math import GOLDEN_RATIO

difference = GOLDEN_RATIO * GOLDEN_RATIO - (GOLDEN_RATIO + 1)

__all__ = ['difference']
```

```r {#rounded}
#' @export
rounded <- round(typerion.constants.math::GOLDEN_RATIO, 3)
```
````

A published notebook can import at most 32 notebooks and 2 MB of their code. Importing a notebook
that has been removed reports `typerion:<workspace>/<notebook> is no longer available.`
