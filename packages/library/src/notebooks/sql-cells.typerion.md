---
typerion: 1
title: "SQL cells"
summary: "Query cell tables and filter the results with controls and chart picks."
preview: "by-target"
---

<!-- cell intro -->
Query tables from other cells with DuckDB SQL.
These examples assume you know `select`, `where` and `group by`.
Read the first query's result to see how many listed missions visited each planet.

The source table is a selection of robotic missions, not a complete mission history.
Each query runs in the browser and exports its result as `rows`.

```csv {#missions key=mission set="target kind"}
mission,target,kind,launched
Mariner 2,Venus,flyby,1962-08-27
Mariner 4,Mars,flyby,1964-11-28
Venera 7,Venus,lander,1970-08-17
Mariner 10,Mercury,flyby,1973-11-03
Viking 1,Mars,lander,1975-08-20
Voyager 2,Neptune,flyby,1977-08-20
Magellan,Venus,orbiter,1989-05-04
Galileo,Jupiter,orbiter,1989-10-18
Cassini,Saturn,orbiter,1997-10-15
MESSENGER,Mercury,orbiter,2004-08-03
Curiosity,Mars,rover,2011-11-26
Juno,Jupiter,orbiter,2011-08-05
Perseverance,Mars,rover,2020-07-30
```

<!-- cell asking -->
## Query a data cell

Read a data cell's table as `cell.<name>`, here `cell.missions`.
The query counts the listed missions to each target and finds their earliest launch date.

```sql {#by-target columns="target:text missions:number first:date" read="code output"}
select target, count(*) as missions, min(launched) as first
from cell.missions
group by target
order by missions desc, target
```

<!-- cell reading -->
## Read the result

Mars has the most missions in this list, with four.
Venus has the earliest launch, Mariner 2 in 1962.
The TypeScript cell below reads those results from the query's `rows`.

After a query runs, its column types are available to check cells that import the result.

```ts {#busiest read="code output"}
import {rows} from 'cell:by-target';

const [first] = rows;
export const busiest = first === undefined ? 'none' : `${first.target}, with ${first.missions} missions`;
export const earliest = rows.toSorted((a, b) => a.first.getTime() - b.first.getTime())[0]?.target;
```

<!-- cell chaining -->
## Use it in another cell

### Query a result

A SQL result is also a table for later SQL cells.
Replace dashes in the cell name with underscores: `by-target` becomes `cell.by_target`.
This query keeps targets with more than one listed mission.

```sql {#revisited columns="target:text missions:number" read="code output"}
select target, missions
from cell.by_target
where missions > 1
```


<!-- cell joining -->
### Join an exported array

Read an exported array of objects as `cell.<name>.<export>`.
Here `cell.planets.distances` holds the target planets' mean distances from the Sun in astronomical units (AU).
The join matches missions to target distances and keeps five rows with the most distant targets.
These are distances from the Sun, not distances traveled by the spacecraft.

```ts {#planets read="code output"}
/** Each planet's mean distance from the Sun, in astronomical units. */
export const distances = [
  {planet: 'Mercury', au: 0.39},
  {planet: 'Venus', au: 0.72},
  {planet: 'Mars', au: 1.52},
  {planet: 'Jupiter', au: 5.2},
  {planet: 'Saturn', au: 9.58},
  {planet: 'Neptune', au: 30.07}
];
```

```sql {#farthest columns="mission:text target:text au:number" read="code output"}
select m.mission, m.target, d.au
from cell.missions m
join cell.planets.distances d on d.planet = m.target
order by d.au desc
limit 5
```

<!-- cell values -->
## Try a change

### Filter with controls

Read another cell's value as `$cell.<name>.<export>`.
Set **Launched since** to 2010 to keep three listed missions.
Then change **Kinds** to filter them further.
Clearing every kind leaves no matching missions.

The slider supplies one value, and the multiselect supplies a list after `in`.
DuckDB binds these parameters as data, so a quote in a value cannot change the SQL.

```ts {#controls read="code output"}
import {multiselect, slider} from 'typerion:input';

/** The earliest launch year the query below keeps. */
export const since = slider({label: 'Launched since', min: 1960, max: 2020, step: 5, value: 1970});

/** The kinds of mission it keeps. */
export const kinds = multiselect({
  label: 'Kinds',
  options: ['flyby', 'lander', 'orbiter', 'rover'],
  value: ['orbiter', 'rover']
});
```

```sql {#chosen columns="mission:text kind:text launched:date" read="code output"}
select mission, kind, launched
from cell.missions
where year(launched) >= $cell.controls.since
  and kind in $cell.controls.kinds
order by launched
```


<!-- cell picking -->
### Filter with a chart pick

A chart pick can also supply a query parameter.
Under **Planets**, select **Mars** to keep its four listed missions in `to-picked`.
Select **Mars** again to clear the pick and include every target.

After `in`, an axis pick supplies its selected categories, or all categories when nothing is picked.
The cell name `per-planet` becomes `per_planet`, following the same dash-to-underscore rule as `by-target`.

```ts {#per-planet read="code output"}
import {chart} from 'typerion:view';
import {rows} from 'cell:by-target';

// Picking a bar filters the mission table as well as highlighting the target.
export const planets = chart(
  {
    $schema: 'https://vega.github.io/schema/vega-lite/v6.json',
    description: 'Missions to each planet',
    data: {values: rows.map(({target, missions}) => ({target, missions}))},
    mark: 'bar',
    encoding: {
      y: {field: 'target', type: 'nominal', sort: '-x', title: null},
      x: {field: 'missions', type: 'quantitative', title: 'Missions', axis: {tickMinStep: 1}}
    }
  },
  {pick: 'y', label: 'Planets'}
);
```

```sql {#to-picked columns="mission:text target:text launched:date" read="code output"}
-- An empty chart pick includes every target, unlike an empty multiselect.
select mission, target, launched
from cell.missions
where target in $cell.per_planet.planets
order by launched
```

<!-- cell python-reading -->
## Limits

The counts describe only the missions listed in `missions`.
A query runs locally in DuckDB, not against a remote database.
Use `cell.<name>` for a table and `$cell.<name>.<export>` for a value parameter.

### Read rows in Python

SQL results remain available to other languages.
Python reads `rows` from `cell.by_target` as a list of dictionaries.
This example totals the first query's counts: 13 missions to 6 planets.

```python {#in-python read="code output"}
from cell.by_target import rows

total = sum(row['missions'] for row in rows)
print(f'{total} missions to {len(rows)} planets.')

__all__ = ['total']
```

