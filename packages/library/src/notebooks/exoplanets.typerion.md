---
typerion: 1
title: "Exoplanets"
summary: "The planets of other stars, read with Polars and DuckDB, and where water could be liquid."
preview: "discoveries"
---

<!-- cell intro -->
The NASA Exoplanet Archive [@nasaExoplanetArchive] lists every planet found round another star and
confirmed. This article reads that list in Python: Polars for the table, DuckDB for the questions SQL
asks best, and Altair to draw them. It ends with one star's planets, and the band round it where water
could be liquid.

```python {#catalogue read="code output"}
import polars as pl
from typerion.view import table

# The archive's confirmed planets, shipped with the notebook, one row each.
planets = pl.read_csv('/data/exoplanets.csv')
planet_count: int = planets.height
first_year: int = planets.select(pl.col('disc_year').min()).item()

__all__ = ['planets', 'planet_count', 'first_year']
# Every planet, which a reader can search, sort and page. Polars does it over the whole catalogue.
table(planets.select(
    planet='pl_name',
    star='hostname',
    method='discoverymethod',
    year='disc_year',
    radius_earths='pl_rade',
    mass_earths='pl_bmasse',
    distance_pc='sy_dist',
))
```

<!-- cell count -->
That is ${cell.catalogue.planet_count} planets, the first found in
${cell.catalogue.first_year}. Counted by year and by how each was found, most are recent, and most were
seen crossing their star.

```sql {#by-year columns="year:number method:text found:number" read=code}
-- SQL says this one best: the planets found each year, by how they were found.
select disc_year as year, discoverymethod as method, count(*) as found
from cell.catalogue.planets
group by all
order by year, method
```

```python {#discoveries read="code output"}
import altair as alt
import polars as pl
from typerion.view import chart
from cell.by_year import rows

# A drag across the bars picks those years, and the sizes below show only their planets.
years = chart(alt.Chart(pl.DataFrame(rows), title='Planets found each year, by method').mark_bar().encode(
    x=alt.X('year:O', title='Year', axis=alt.Axis(values=list(range(1995, 2030, 5)))),
    y=alt.Y('found:Q', title='Planets'),
    color=alt.Color('method:N', title='Method'),
).properties(width='container'), pick='x', label='Years')

__all__ = ['years']
```

<!-- cell transits -->
## Most planets cross their star

A planet that passes in front of its star dims it a little, once a year of its own, and that dip is how
most of the list was found. Its depth gives the planet's size, and the star's wobble gives its mass.
Together they say what a planet is made of: rock and iron stay small for their mass, gas swells.

```python {#sizes read="code output"}
import altair as alt
import polars as pl
from typerion.input import choice, slider
from typerion.view import chart
from cell.catalogue import planets
from cell.discoveries import years

method = choice(options=['Transit', 'Radial Velocity'], value='Transit', label='Found by')
coolest = slider(min=2500, max=7000, value=4000, step=100, unit='K', label='Stars up to')

shown = planets.filter(
    (pl.col('discoverymethod') == method)
    & (pl.col('st_teff') <= coolest)
    & pl.col('pl_rade').is_not_null()
    & pl.col('pl_bmasse').is_not_null()
    # The years picked on the chart above, every year until a reader picks.
    & years.contains(pl.col('disc_year'))
)

# One grid line per power of ten, so the points stand out from the grid.
MASS_TICKS = [0.01, 0.1, 1, 10, 100, 1000, 10000]
RADIUS_TICKS = [0.1, 1, 10, 100]

# Only the columns the chart draws, since Altair carries the whole table into the figure.
drawn = shown.select('pl_name', 'pl_bmasse', 'pl_rade')

chart(alt.Chart(drawn, title=f'{shown.height} planets, mass against radius').mark_circle(size=18, opacity=0.6).encode(
    x=alt.X('pl_bmasse:Q', scale=alt.Scale(type='log'), axis=alt.Axis(values=MASS_TICKS), title='Mass (Earths)'),
    y=alt.Y('pl_rade:Q', scale=alt.Scale(type='log'), axis=alt.Axis(values=RADIUS_TICKS), title='Radius (Earths)'),
    tooltip=['pl_name', 'pl_bmasse', 'pl_rade'],
).properties(width='container'))
```

<!-- cell water -->
## Where water could be liquid

A planet warms until it glows away as much heat as its star gives it. By the Stefan-Boltzmann law, a
planet that reflects a share $A$ of the light of a star of brightness $L$ settles at a temperature $T$ at
a distance

$$d = \sqrt{\frac{(1 - A)\,L}{16 \pi \sigma T^4}}$$

With $A = 0.3$, water's boiling and freezing points give the inner and outer edges of a band where it
could be liquid.

```python {#zone read="code output"}
import math
from typing import TypedDict

import polars as pl
from typerion.astronomy.constants import ASTRONOMICAL_UNIT, SOLAR_LUMINOSITY
from typerion.physics.constants import STEFAN_BOLTZMANN_CONSTANT
from cell.catalogue import planets

# How much of its star's light a planet reflects. The Earth's is about 0.3.
ALBEDO = 0.3
FREEZING_KELVIN = 273.15
BOILING_KELVIN = 373.15
# The systems with the most planets whose distance and star are both known.
SYSTEM_COUNT = 24


class Orbit(TypedDict):
    name: str
    au: float
    radius: float | None


class System(TypedDict):
    host: str
    kelvin: float
    inner_au: float
    outer_au: float
    planets: list[Orbit]


def warm_distance_au(luminosity: float, kelvin: float) -> float:
    """Where a planet keeping (1 - ALBEDO) of the light, and glowing from its whole surface, is at kelvin."""
    watts = luminosity * SOLAR_LUMINOSITY
    metres = math.sqrt((1 - ALBEDO) * watts / (16 * math.pi * STEFAN_BOLTZMANN_CONSTANT * kelvin**4))
    return metres / ASTRONOMICAL_UNIT


def describe(host: str) -> System:
    rows = known.filter(pl.col('hostname') == host).sort('pl_orbsmax')
    # The archive gives a star's brightness as the log of its luminosity in Suns.
    luminosity = 10 ** rows['st_lum'][0]
    return {
        'host': host,
        'kelvin': float(rows['st_teff'][0]),
        'inner_au': warm_distance_au(luminosity, BOILING_KELVIN),
        'outer_au': warm_distance_au(luminosity, FREEZING_KELVIN),
        'planets': [
            {'name': row['pl_name'], 'au': row['pl_orbsmax'], 'radius': row['pl_rade']}
            for row in rows.iter_rows(named=True)
        ],
    }


known = planets.drop_nulls(['pl_orbsmax', 'st_lum', 'st_teff'])
hosts = (
    known.group_by('hostname')
    .agg(pl.len().alias('count'))
    .sort(['count', 'hostname'], descending=[True, False])
    .head(SYSTEM_COUNT)['hostname']
)
systems: list[System] = [describe(host) for host in hosts]
sun_inner_au: float = round(warm_distance_au(1, BOILING_KELVIN), 2)
sun_outer_au: float = round(warm_distance_au(1, FREEZING_KELVIN), 2)

__all__ = ['systems', 'sun_inner_au', 'sun_outer_au', 'warm_distance_au']
```

<!-- cell band -->
Round the Sun the band runs from $d_\text{inner} = ${cell.zone.sun_inner_au}\,\text{au}$ to
$d_\text{outer} = ${cell.zone.sun_outer_au}\,\text{au}$, so the Earth, at 1 au, sits just outside it: this simple estimate leaves out the greenhouse warming that
keeps the Earth's oceans liquid. Pick a star to see its planets against its own band.

```ts {#explorer}
import {choice} from 'typerion:input';
import {signal} from 'typerion:signal';
import {canvas, caption, legend, readout} from 'typerion:view';
import {systems} from 'cell:zone';

/** Seven planets round a cool, dim star, with some of them in its band. */
const FIRST_HOST = 'TRAPPIST-1';

export const host = choice({
  label: 'Star',
  options: systems.map(system => system.host),
  value: systems.some(system => system.host === FIRST_HOST) ? FIRST_HOST : (systems[0]?.host ?? '')
});

/** The distances the view spans, in astronomical units, on a log scale. */
const NEAREST_AU = 0.005;
const FARTHEST_AU = 5;
const MARGIN = 28;
/** A planet's dot grows with the square root of its radius, so a giant does not swamp the rest. */
const DOT_PER_ROOT_EARTH = 4;
const UNKNOWN_DOT = 3;

const said = signal('');
readout(said);

canvas(({context, width, height, color}) => {
  const system = systems.find(candidate => candidate.host === host.get());
  if (system === undefined) {
    return;
  }
  const xOf = (au: number) =>
    MARGIN + (Math.log(au / NEAREST_AU) / Math.log(FARTHEST_AU / NEAREST_AU)) * (width - 2 * MARGIN);
  const middle = height / 2;

  context.fillStyle = color('green');
  context.globalAlpha = 0.18;
  context.fillRect(xOf(system.inner_au), MARGIN, xOf(system.outer_au) - xOf(system.inner_au), height - 2 * MARGIN);
  context.globalAlpha = 1;

  context.strokeStyle = color('grey');
  context.setLineDash([4, 4]);
  context.beginPath();
  context.moveTo(xOf(1), MARGIN);
  context.lineTo(xOf(1), height - MARGIN);
  context.stroke();
  context.setLineDash([]);

  context.font = '13px system-ui, sans-serif';
  context.textAlign = 'center';
  for (const [index, planet] of system.planets.entries()) {
    const x = xOf(planet.au);
    const radius = planet.radius === null ? UNKNOWN_DOT : Math.sqrt(planet.radius) * DOT_PER_ROOT_EARTH;
    context.fillStyle = color('blue');
    context.beginPath();
    context.arc(x, middle, radius, 0, Math.PI * 2);
    context.fill();
    // Names alternate above and below, so close neighbours stay readable.
    context.fillStyle = color('grey');
    // A planet named for its star shows only its letter. Some, such as KOI-351's, carry another name.
    const label = planet.name.startsWith(system.host) ? planet.name.slice(system.host.length).trim() : planet.name;
    context.fillText(label, x, index % 2 === 0 ? middle - radius - 8 : middle + radius + 16);
  }

  context.fillStyle = color('grey');
  context.textAlign = 'left';
  context.fillText(`${NEAREST_AU} au`, MARGIN, height - 8);
  context.textAlign = 'right';
  context.fillText(`${FARTHEST_AU} au`, width - MARGIN, height - 8);

  const inBand = system.planets.filter(planet => planet.au >= system.inner_au && planet.au <= system.outer_au);
  said.set(
    `${system.planets.length} planets round a ${Math.round(system.kelvin)} K star, ${inBand.length} in the band`
  );
});

legend([
  {ink: 'green', label: 'where water could be liquid'},
  {ink: 'blue', label: 'the planets, sized by radius'},
  {ink: 'grey', label: 'the Earth’s distance from the Sun'}
]);
caption('A star’s planets by their distance from it, on a log scale, and the band this simple estimate gives water.');
```

```html {for=explorer}
<canvas data-view width="640" height="300"></canvas>
```

```css {for=explorer}
canvas {
  max-width: 640px;
}
```

```python {#exports read=""}
# What another notebook gets when it imports this one, as typerion.examples.exoplanets in Python
# or typerion:examples/exoplanets in TypeScript, which gets the data but not the function.
from cell.zone import systems, warm_distance_au

__all__ = ['warm_distance_au', 'systems']
```

<!-- cell outro -->
TRAPPIST-1's planets all sit closer to their star than Mercury to the Sun, yet some are in its band: a
cool, dim star moves the band in. The archive itself is described by Christiansen and others
[@christiansen2025], and every planet in it rests on the papers that found it.

```bibtex {.references}
@misc{nasaExoplanetArchive,
  author = {{NASA Exoplanet Archive}},
  title = {Planetary Systems Composite Parameters},
  year = {2026},
  howpublished = {NASA Exoplanet Archive, Caltech/IPAC},
  url = {https://exoplanetarchive.ipac.caltech.edu},
  doi = {10.26133/NEA13},
  note = {Retrieved 26 October 2026. This research has made use of the NASA Exoplanet Archive, which is
    operated by the California Institute of Technology, under contract with the National Aeronautics and
    Space Administration under the Exoplanet Exploration Program.}
}

@article{christiansen2025,
  author = {Christiansen and others},
  title = {The {NASA} Exoplanet Archive and Exoplanet Follow-up Observing Program: Data, Tools, and Usage},
  journal = {The Planetary Science Journal 6, 186},
  year = {2025},
  doi = {10.3847/psj/ade3c2},
  url = {https://doi.org/10.3847/psj/ade3c2},
  licence = {CC BY 4.0}
}
```
