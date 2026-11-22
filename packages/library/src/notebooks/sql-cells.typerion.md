---
typerion: 1
title: "SQL cells"
summary: "Everything a SQL cell can ask, of every kind of table, with an example of each."
preview: "by-target"
---

<!-- cell intro -->
Query a data cell, join another cell's rows and filter the results with controls or chart picks.
The examples use DuckDB SQL and assume you know `select`, `where` and `group by`.

The table holds a selection of robotic missions to other planets. Each query runs in the browser
and exports its result as `rows` for later cells to read.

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
## Grouping a data cell

Name a data cell's table as `cell.<name>`, so this one is `cell.missions`. The query counts the
listed missions to each target and finds the earliest launch date.

```sql {#by-target columns="target:text missions:number first:date" read="code output"}
select target, count(*) as missions, min(launched) as first
from cell.missions
group by target
order by missions desc, target
```

<!-- cell reading -->
## Reading a result

Import a SQL result's `rows` just like a data cell's. Typerion records the result's columns after a
run and uses them to check later cells. Here the TypeScript cell finds the busiest target and the
earliest launch.

```ts {#busiest read="code output"}
import {rows} from 'cell:by-target';

const [first] = rows;
export const busiest = first === undefined ? 'none' : `${first.target}, with ${first.missions} missions`;
export const earliest = rows.toSorted((a, b) => a.first.getTime() - b.first.getTime())[0]?.target;
```

<!-- cell chaining -->
## A query of a query

One SQL cell's result is a table for the next. `by-target`'s is `cell.by_target`, with the dash
as an underscore, as Python spells it.

```sql {#revisited columns="target:text missions:number" read="code output"}
select target, missions
from cell.by_target
where missions > 1
```


<!-- cell joining -->
## Joining another cell's array

An exported array of objects is a table named `cell.<name>.<export>`. Here `cell.planets.distances`
holds the target planets' mean distances from the Sun in astronomical units (AU).
The join matches each mission to its target's distance, then shows five missions with the most distant targets in this list.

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
## Reading a value

Read another cell's value as `$cell.<name>.<export>`. Move **Launched since** to 2010 to keep the
three listed missions launched that year or later, then change **Kinds** to filter them further.

The slider supplies one value and the multiselect supplies a list after `in`. DuckDB binds them
as data, so a quote in a value cannot change the SQL.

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
## Filtering with a chart pick

A chart pick is a parameter too. Select **Mars** under the chart to show only its missions in the
query below. `per-planet` becomes `per_planet` in SQL, as a cell name's dashes become underscores.

An axis pick with nothing selected includes every target. After `in`, it supplies the selected categories.

```ts {#per-planet read="code output"}
import {chart} from 'typerion:view';
import {rows} from 'cell:by-target';

// A click on a planet's bar picks it, and the query below keeps its missions.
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
-- A chart's pick is a parameter too: after `in`, its picked planets, all of them until a reader picks.
select mission, target, launched
from cell.missions
where target in $cell.per_planet.planets
order by launched
```

<!-- cell python-reading -->
## Reading rows in Python

Read `rows` from `cell.by_target` in Python as a list of dictionaries.
This cell totals the mission counts from the first query.

```python {#in-python read="code output"}
from cell.by_target import rows

total = sum(row['missions'] for row in rows)
print(f'{total} missions to {len(rows)} planets.')

__all__ = ['total']
```

