---
typerion: 1
title: "Diagrams"
summary: "Everything a diagram can show, in Mermaid and Graphviz, with an example of each."
---

<!-- cell intro -->
A diagram is a fenced block in a text cell, written in Mermaid or Graphviz. Each diagram below shows its
source above what it draws.

<!-- cell sequence -->
## A sequence, in Mermaid

Mermaid draws many kinds of diagram that Graphviz can't, such as this sequence of what happens when you
open a published notebook like this one.

<!-- cell opening {read="code output"} -->
```mermaid
sequenceDiagram
  participant Reader
  participant Page
  participant Sandbox
  Reader->>Page: Opens a notebook
  Page-->>Reader: Text, diagrams and values, ready
  Page->>Sandbox: Runs the built code
  Sandbox-->>Page: Live values
  Reader->>Page: Searches a table
  Page-->>Reader: Rows, published whole
  Reader->>Page: Moves a Python slider
  Page->>Sandbox: Starts Python, if not yet
```

<!-- cell opening-notes -->
The page arrives with its text, diagrams and values already in place, rendered ahead of time, and
every figure holds its size from the first paint, so nothing moves as live values arrive. The
notebook's code runs in a sandbox, on an origin of its own, apart from the page. Python starts only
for a notebook with a Python cell: early on a fast connection once the page is idle, and otherwise
when a reader reaches for it.

```csv {#planets key=name set=kind}
name,kind,rings,moons
Mercury,rocky,false,0
Venus,rocky,false,0
Earth,rocky,false,1
Mars,rocky,false,2
Jupiter,gas giant,true,115
Saturn,gas giant,true,293
Uranus,ice giant,true,29
Neptune,ice giant,true,16
```

```ts {#counts read="code output"}
import {rows} from 'cell:planets';
import type {Name} from 'cell:planets';

const ringed = rows.filter(planet => planet.rings);

export const planets = rows.length;
export const withRings = ringed.length;
export const gasGiants = ringed.filter(planet => planet.kind === 'gas giant').length;
export const iceGiants = ringed.filter(planet => planet.kind === 'ice giant').length;

export const moons = Object.fromEntries(
  rows.map(planet => [planet.name, planet.moons === 1 ? '1 moon' : `${planet.moons} moons`])
) as Record<Name, string>;
```

<!-- cell live -->
## Live values, in Mermaid

A label can hold a live value, as a sentence can. Each count below comes from the cell above, so the
diagram follows the table. Open **Edit** and untick a planet's rings to watch it change.

<!-- cell pipeline {read="code output"} -->
```mermaid
flowchart LR
  all["${cell.counts.planets} planets"] --> ringed["${cell.counts.withRings} with rings"]
  ringed --> gas["${cell.counts.gasGiants} gas giants"]
  ringed --> ice["${cell.counts.iceGiants} ice giants"]
```

<!-- cell dense -->
## A dense graph, in Graphviz

Graphviz lays out a big, tangled graph well. Here are the 24 divisors of 360, which is 72 × 5: on the
left the divisors of 72, and on the right five times each. Each divisor is joined to those it makes
when multiplied by 2 (solid), 3 (dashed) or 5 (dotted), and each row holds the divisors with the same
number of prime factors, counted with repeats, so 12 = 2 × 2 × 3 sits a row above 24.

<!-- cell divisors {read="code output"} -->
```dot
digraph {
  node [shape=circle, width=0.5, fixedsize=true]
  edge [arrowhead=none]
  subgraph cluster_72 { label="Divisors of 72"
    1; 2; 3; 4; 6; 8; 9; 12; 18; 24; 36; 72 }
  subgraph cluster_5 { label="Five times each"
    5; 10; 15; 20; 30; 40; 45; 60; 90; 120; 180; 360 }

  1 -> 2 -> 4 -> 8; 3 -> 6 -> 12 -> 24; 9 -> 18 -> 36 -> 72
  5 -> 10 -> 20 -> 40; 15 -> 30 -> 60 -> 120; 45 -> 90 -> 180 -> 360

  edge [style=dashed]
  1 -> 3 -> 9; 2 -> 6 -> 18; 4 -> 12 -> 36; 8 -> 24 -> 72
  5 -> 15 -> 45; 10 -> 30 -> 90; 20 -> 60 -> 180; 40 -> 120 -> 360

  edge [style=dotted]
  1 -> 5; 2 -> 10; 3 -> 15; 4 -> 20; 6 -> 30; 8 -> 40
  9 -> 45; 12 -> 60; 18 -> 90; 24 -> 120; 36 -> 180; 72 -> 360
}
```

<!-- cell moons-intro -->
## Live values, in Graphviz

The planets again, grouped by kind, each with its known moons from the table, as of June 2026 [@jupiterMoons; @saturnMoons; @uranusMoons;
@neptuneMoons]. The planets and groups
are written in the fence, and only the labels are live. Graphviz redraws a graph in a few
milliseconds, so open **Edit**, change a moon count in the table, and the graph follows.

<!-- cell moons {read="code output"} -->
```dot
digraph {
  ranksep=0.2
  node [shape=box, style=rounded, width=1.1]
  edge [style=invis]
  subgraph cluster_rocky { label="Rocky"
    Mercury [label="Mercury\n${cell.counts.moons.Mercury}"]
    Venus [label="Venus\n${cell.counts.moons.Venus}"]
    Earth [label="Earth\n${cell.counts.moons.Earth}"]
    Mars [label="Mars\n${cell.counts.moons.Mars}"]
    Mercury -> Venus -> Earth -> Mars }
  subgraph cluster_gas { label="Gas giants"
    Jupiter [label="Jupiter\n${cell.counts.moons.Jupiter}"]
    Saturn [label="Saturn\n${cell.counts.moons.Saturn}"]
    Jupiter -> Saturn }
  subgraph cluster_ice { label="Ice giants"
    Uranus [label="Uranus\n${cell.counts.moons.Uranus}"]
    Neptune [label="Neptune\n${cell.counts.moons.Neptune}"]
    Uranus -> Neptune }
}
```

<!-- cell choosing -->
## When to reach for which

- **Mermaid** for most diagrams, and for its many kinds: sequences, flowcharts, timelines, Gantt
  charts and more.
- **Graphviz** when a graph gets big or dense, or its values change quickly, since it lays out a graph
  in a few milliseconds.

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
