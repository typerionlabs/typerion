---
typerion: 1
title: "Data cells"
summary: "Everything a data cell can hold, with an example of each."
preview: "planets"
---

<!-- cell intro -->
A data cell is a small table you type into. Other cells read it like any other cell, by its name and
its columns. This one holds the eight planets: what kind each is, its known moons as of June 2026 [@jupiterMoons; @saturnMoons; @uranusMoons; @neptuneMoons],
whether it has rings, and when it was discovered, left blank for the planets known since antiquity.

```csv {#planets key=name set=kind read=output}
name,kind,moons,rings,discovered
Mercury,rocky,0,false,
Venus,rocky,0,false,
Earth,rocky,1,false,
Mars,rocky,2,false,
Jupiter,gas giant,115,true,
Saturn,gas giant,293,true,
Uranus,ice giant,29,true,1781-03-13
Neptune,ice giant,16,true,1846-09-23
```

```ts {#picker read="code output"}
import {table} from 'typerion:view';
import {rows} from 'cell:planets';

// The same rows as a table a reader picks from. The picks are planets, typed as the rows are, and
// the key keeps each pick on its planet when a value in the table changes.
export const picked = table(rows, {select: 'many', key: 'name'});
```

<!-- cell reading -->
## Reading it

A cell imports the table's `rows`, or one planet by its chosen key from `byKey`. Without a key column, the
table has no `byKey` export.

In TypeScript, `Row` describes one row, and `Row['kind']` gives its kind column's type. Column names
stay exact, including spaces and punctuation. Each column keeps what it holds: moons are numbers,
rings are checked or not, and a discovery is a date, or `undefined` when blank.

```ts {#lookups read="code output"}
import {byKey, rows} from 'cell:planets';
import type {Row} from 'cell:planets';

// A name the table doesn't hold, such as byKey.Saturnn, is an error here.
export const saturnMoons = byKey.Saturn.moons;
export const saturnKind: Row['kind'] = byKey.Saturn.kind;

// A checkbox reads as true or false.
export const ringed = rows.filter(planet => planet.rings).map(planet => planet.name);
```

<!-- cell following -->
## A chart from the rows

The chart reads every row. Change a value and the chart follows, with no Run. Open **Edit** to try it.
Pick planets in the table above, and the chart shows them in full color and the rest muted.

```ts {#moons read="code output"}
import {chart} from 'typerion:view';
import {rows} from 'cell:planets';
import {picked} from 'cell:picker';

// Read at the top level, so the chart draws again with each pick. With none picked, every planet is.
const names = new Set(picked.get().map(planet => planet.name));

// A click on a kind in the legend, or on a bar, picks that kind, and the cell below reads it.
export const kinds = chart(
  {
  $schema: 'https://vega.github.io/schema/vega-lite/v6.json',
  description: 'Known moons of each planet, colored by kind, with the picked planets in full color',
  data: {
    values: rows.map(({name, kind, moons}) => ({
      name,
      kind,
      moons,
      picked: names.size === 0 || names.has(name)
    }))
  },
  encoding: {
    y: {field: 'name', type: 'nominal', sort: null, title: null},
    x: {field: 'moons', type: 'quantitative', title: 'Known moons'}
  },
  layer: [
    {
      mark: 'bar',
      encoding: {
        color: {field: 'kind', type: 'nominal', title: null},
        opacity: {condition: {test: 'datum.picked', value: 1}, value: 0.25}
      }
    },
    // Each count beside its bar, so a planet of no moons still reads.
    {
      mark: {type: 'text', align: 'left', dx: 4},
      encoding: {text: {field: 'moons'}}
    }
  ]
  },
  {pick: 'color', label: 'Kinds'}
);
```

```ts {#kind-moons read="code output"}
import {rows} from 'cell:planets';
import {kinds} from 'cell:moons';

// The pick is typed by the chart's data, so a kind is one of the table's kinds. Nothing picked means
// every kind.
const pick = kinds.get();
export const pickedKinds = pick.categories ?? [];
export const moonsOfKinds = rows.filter(({kind}) => pick.contains(kind)).reduce((sum, {moons}) => sum + moons, 0);
```

<!-- cell python -->
## From Python

Python reads the same table, by the same names. A row is a dictionary of its columns, and a blank is
`None`.

```python {#giants read="code output"}
from cell.planets import byKey, rows

gas_giant_moons = sum(planet['moons'] for planet in rows if planet['kind'] == 'gas giant')
print(f'The gas giants have {gas_giant_moons} known moons between them.')

uranus_found = byKey['Uranus']['discovered']
if uranus_found is not None:
    print(f'Uranus was discovered in {uranus_found.year}.')

__all__ = ['gas_giant_moons']
```

<!-- cell r -->
## From R

R reads the same table as a data frame, by the same names, and a blank is `NA`.

```r {#ringed shares="" read="code output"}
planets <- cell.planets::rows

ringed <- subset(planets, rings)
cat(sprintf("%d planets have rings, with %d known moons between them.\n", nrow(ringed), sum(ringed$moons)))

typerion::table(aggregate(moons ~ kind, data = planets, FUN = sum))
```

<!-- cell sql -->
## From SQL

A SQL cell names the table as `cell.planets`, and DuckDB answers the question in the browser. Its
result is a table too, typed by its columns for the cells that read it.

```sql {#by-kind columns="kind:text planets:number moons:number ringed:number" read="code output"}
select kind, count(*) as planets, sum(moons) as moons, count(*) filter (where rings) as ringed
from cell.planets
group by kind
order by moons desc
```

<!-- cell filling -->
## Filling one in

- **Paste** rows from a spreadsheet straight into the grid.
- **Import CSV** in the cell's ⋯ menu adds a file's rows, and **Export CSV** saves the table as a file.
- **A value that doesn't fit,** such as a word among numbers, is marked in the grid, and the cells that
  read the table wait for it. Fix the value, or change the column's type from its header.
- **A big table,** of thousands of rows, is better kept as a data file beside the notebook. The grid
  says so when a table grows that large.

```bibtex {.references}
@misc{jupiterMoons,
  author = {{Wikipedia contributors}},
  title = {Moons of Jupiter},
  year = {2026},
  publisher = {Wikipedia},
  url = {https://en.wikipedia.org/wiki/Moons_of_Jupiter},
  licence = {CC BY-SA 4.0}
}

@misc{saturnMoons,
  author = {{Wikipedia contributors}},
  title = {Moons of Saturn},
  year = {2026},
  publisher = {Wikipedia},
  url = {https://en.wikipedia.org/wiki/Moons_of_Saturn},
  licence = {CC BY-SA 4.0}
}

@misc{uranusMoons,
  author = {{Wikipedia contributors}},
  title = {Moons of Uranus},
  year = {2026},
  publisher = {Wikipedia},
  url = {https://en.wikipedia.org/wiki/Moons_of_Uranus},
  licence = {CC BY-SA 4.0}
}

@misc{neptuneMoons,
  author = {{Wikipedia contributors}},
  title = {Moons of Neptune},
  year = {2026},
  publisher = {Wikipedia},
  url = {https://en.wikipedia.org/wiki/Moons_of_Neptune},
  licence = {CC BY-SA 4.0}
}

```
