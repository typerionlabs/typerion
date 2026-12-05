# Cells and values

A cell is a module with a unique name. It shares values only by exporting them, and a later cell
imports them by the cell's name. Values cross languages as data: numbers, strings, booleans, dates,
lists, records and tables. A function or a model stays in its own language. A cell imports only
from cells above it.

A present but missing value is `null` in TypeScript: a data-cell blank, SQL `NULL`, Python `None`
or R `NA`. Nullable columns are `T | null`. `undefined` means an absent optional value.
Use `??` for a default that handles either. An empty checkbox is unchecked (`false`).

A calendar day stays Python `datetime.date`, R `Date` and SQL `DATE`. In TypeScript it is a `Date`
at UTC midnight with a calendar-day marker. Typerion formats that day in UTC. For your own
formatting, use UTC accessors or `toISOString().slice(0, 10)`, not local `Date` getters.
A plain TypeScript `new Date(...)` is a timestamp, even at midnight.

Timestamps without a zone cross as UTC. Zoned timestamps retain their instant, normalized to UTC,
not their original zone name. JavaScript's millisecond precision bounds crossings.
SQL `TIME` and Python `datetime.time` cross as a TypeScript `{__typerionTime: "HH:MM:SS"}` value,
with fractional seconds when present. R has no base time-of-day type and receives that clock as text.

## How cells run

Opening a notebook starts a run, and an article may wait to run cells farther down until you reach them.
In Edit, Run or ⌘/Ctrl+Enter runs this cell. Shift+Enter runs code and moves to the next cell.
The next text cell opens for editing. At the end, Shift+Enter adds an empty code cell of the same
language and focuses it. Leaving that cell empty adds nothing to the reader's page.
Shift+Enter in a text cell inserts a newline. On a phone, these shortcuts need a hardware keyboard.
Run all or ⌘/Ctrl+Shift+Enter runs all cells.
A code edit waits for a run and marks its output “Code changed”. Opening Preview also runs pending edits.
Data-grid edits run automatically.

Running a cell also reruns the cells that import from it, directly or through other cells, in dependency
order. Changed or unrun inputs run first, while unchanged inputs and unrelated cells keep their results.
A cell imports only from cells above it, so the dependency graph has no cycles.

Changing a control reruns cells that read its signal at the top level, followed by the cells that import
from them. In TypeScript, a read inside an effect or drawing reruns only that part.
Python, R and Lua controls rerun their own cell, and imported signals arrive as current values in Python,
R, Lua and SQL.

Control changes let a running cell finish, then rerun it with the latest inputs, skipping intermediate values.

When a cell cannot run, its previous result stays visible, marked “Output · Previous result”. Its status
says why. A reader page keeps the previous result while it updates, with a quiet sweep for a longer wait.
In Edit, a changed input is named above the result, such as “Output · days changed”.

A shared value belongs to the cell that made it. Importing cells cannot change its supported data.
TypeScript freezes shared plain objects and arrays. This includes data-cell and SQL rows and the
JavaScript data converted from Python, R and Lua. Imported data is deeply read-only.
You can build and change your own data while your cell runs.

Controls and signals stay live through their methods. Their plain-data contents are protected too:
replace a value with `.set()` rather than changing what `.get()` returns.

Python importing cells receive private, writable copies of supported native data.
Supported types are built-in dicts, lists, sets, tuples, frozensets and bytearrays, NumPy element data,
pandas DataFrame and Series data, and dataclasses with ordinary fields. Nested supported data is copied
too, including pandas object-column contents, ordinary axes and attributes.
Repeated references stay aliases within one reader's run. Distinct NumPy views
become independent arrays, so changing one does not change another view or the producer.

R's ordinary vectors, lists and data frames use copy-on-modify. SQL inputs are private materialized
tables. R environments, R6 objects, data.table reference writes and external pointers, and SQL session
state are not isolated.

This protects data, not every kind of state. TypeScript typed arrays, Map, Set, Date, class instances,
functions, page elements, File, Blob and objects with getters or setters are not frozen.
Python functions and their closures, general classes and models, container subclasses, modules,
generators, open files, Polars objects and other library types and native resources are not copied.
Custom pandas extension dtypes, extension-array internals such as categorical labels and sparse
indices, and NumPy dtype metadata are outside protection. Changing these can still change the
producer, even through a copied frame or container. Objects that reject inspection or freezing are
outside the JavaScript guarantee too. Controls and chart picks retain their managed live behavior.

Protecting new data is limited to 100,000 plain objects and arrays with 500,000 own properties per
publication. A larger result fails with a request to share less data. Already protected data can pass
through without another walk. The rule applies when older published notebooks run too.
Their recorded output needs no migration.

Python copying is limited per reader run to 100,000 containers, 500,000 visited items and 128 MiB
of copied native buffers. Numeric arrays and frames copy their buffers without visiting each scalar.
Deeply nested or larger imports fail with a request to share a smaller or shallower result.
Separate readers pay for separate copies. No producer is silently rerun to repair a reader's write.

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
reaches TypeScript as `unknown`. Another Python cell keeps native types.
Python importing cells receive private, writable copies of supported native data.
Other languages get a data frame's rows.
A TypeScript signal arrives as its current value, and the cell runs again when it moves.

The checker reads literal lists or tuples in `__all__`, including multiline forms and statements
separated by semicolons. It follows reassignment, literal concatenation, `+=`, `append` and `extend`.
If code computes the names, the checker says it cannot determine the exports.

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

Import another notebook’s last code cell by its path:
`typerion:<workspace>/<notebook>` in TypeScript, `typerion.<workspace>.<notebook>` in Python or Lua, and
`typerion.<workspace>.<notebook>::` in R, whatever language that cell is in. Python and R write a path's
dashes as underscores, and a person's notebook `typerion:@milo/my-data` as
`typerion.handle.milo.my_data`. The constants sets, such as `typerion:constants/math`, work the same
way. The lock pins each imported notebook to the published version it was first checked
against. A value from a notebook
whose exports cell is TypeScript is untyped in a Python or R cell, and a TypeScript function stays with
TypeScript cells.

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

A published notebook can import at most 32 notebooks and 2 MB of their code. A notebook that was
published and is gone reads `typerion:<workspace>/<notebook> is no longer available.` at its import.
