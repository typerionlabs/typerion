---
typerion: 1
title: "Data cells"
summary: "Everything a data cell can hold, with an example of each."
preview: "planets"
---

<!-- cell intro -->
Create a typed table in a data cell, then read its rows from TypeScript, Python, R or SQL.
The examples assume you know how a cell imports another cell's exports.

This table holds the eight planets: their kinds, known moons as of June 2026 [@jupiterMoons; @saturnMoons; @uranusMoons; @neptuneMoons],
rings and discovery dates. A blank date means the planet was known since antiquity.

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

<!-- cell reading -->
## Reading rows and keys

A cell imports the whole table as `rows`. The data cell's `key=name` also provides `byName`, so
`byName.Saturn` reads Saturn's row, and `set=kind` limits that column to the kinds in the table.

Columns keep their types: `moons` is a number, `rings` is a boolean and `discovered` is a date.
A blank date is `undefined` in TypeScript.

```ts {#lookups read="code output"}
import {byName, rows} from 'cell:planets';

// A name the table doesn't hold, such as byName.Saturnn, is an error here.
export const saturnMoons = byName.Saturn.moons;
export const saturnKind = byName.Saturn.kind;

export const ringed = rows.filter(planet => planet.rings).map(planet => planet.name);
```
<!-- cell picking -->
## Picking rows

Use `table(rows, {select: 'many', key: 'name'})` to let a reader pick planets. The key keeps each
pick on its planet when a value changes. Select Saturn here, then look at the chart below.

```ts {#picker read="code output"}
import {table} from 'typerion:view';
import {rows} from 'cell:planets';

// The same rows as a table a reader picks from. The picks are planets, typed as the rows are, and
// the key keeps each pick on its planet when a value in the table changes.
export const picked = table(rows, {select: 'many', key: 'name'});
```


<!-- cell following -->
## A chart from the rows

The chart reads the table's rows and the reader's picks. Selected planets stay in full color while
the others fade. With no planets selected, every bar stays in full color.

In **Edit a copy**, change Saturn's moon count in the grid and watch its bar follow without pressing **Run**.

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
<!-- cell kind-reading -->
Choose **gas giant** under the chart to total the moons of that kind. The cell below reads
`kinds.get()` and uses `contains` to keep the matching rows. Clear the pick to include every kind.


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

Python reads `rows` as a list of dictionaries and `byName` as a dictionary of rows. A blank date is
`None`. This example totals the gas giants' moons and reads Uranus's discovery year.

```python {#giants read="code output"}
from cell.planets import byName, rows

gas_giant_moons = sum(planet['moons'] for planet in rows if planet['kind'] == 'gas giant')
print(f'The gas giants have {gas_giant_moons} known moons between them.')

uranus_found = byName['Uranus']['discovered']
if uranus_found is not None:
    print(f'Uranus was discovered in {uranus_found.year}.')

__all__ = ['gas_giant_moons']
```

<!-- cell r -->
## From R

R reads `rows` as a data frame, with `NA` for a blank date. This example counts the ringed planets
and groups the moon counts by kind.

```r {#ringed shares="" read="code output"}
planets <- cell.planets::rows

ringed <- subset(planets, rings)
cat(sprintf("%d planets have rings, with %d known moons between them.\n", nrow(ringed), sum(ringed$moons)))

typerion::table(aggregate(moons ~ kind, data = planets, FUN = sum))
```

<!-- cell sql -->
## From SQL

A SQL cell reads the table as `cell.planets`. This query counts planets, moons and ringed planets
by kind. [SQL cells](/examples/sql-cells) shows joins and queries controlled by a reader.

```sql {#by-kind columns="kind:text planets:number moons:number ringed:number" read="code output"}
select kind, count(*) as planets, sum(moons) as moons, count(*) filter (where rings) as ringed
from cell.planets
group by kind
order by moons desc
```

<!-- cell filling -->
## Filling one in

Open **Edit a copy** to work in the grid.

- Paste rows from a spreadsheet into the grid.
- Choose **Import table…** in the cell's ⋯ menu to replace the table or append rows from CSV or TSV.
  **Export CSV** saves it as a file.
- A value that does not fit its column's type is marked in the grid. Cells that read the table wait
  until you fix it or change the type from the column header.

A notebook cannot carry separate data files yet. For a larger table, read a public URL that permits
cross-origin requests, or let the reader choose a file as in [Files](/examples/files).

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
