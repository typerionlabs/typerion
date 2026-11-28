---
typerion: 1
title: "Diagrams"
summary: "Write sequences and graphs as text, with labels that follow your data."
---

<!-- cell intro -->
Draw sequences, flowcharts and graphs in text cells with Mermaid or Graphviz.
Start with [Text cells](/examples/text-cells) if Markdown fences or live values are new to you.
Compare each diagram's source with its drawing to see how text defines participants, nodes and connections.

<!-- cell sequence -->
## A sequence in Mermaid

A sequence diagram shows messages between participants in time order.
This example follows a reader opening a notebook, searching a table and changing a control.
Put the diagram inside a Markdown fence marked `mermaid`, with `sequenceDiagram` on its first line.

<!-- cell opening {read="code output"} -->
```mermaid
sequenceDiagram
  participant Reader
  participant Page
  participant Sandbox
  Reader->>Page: Opens a notebook
  Page-->>Reader: Text, recorded output and controls
  Reader->>Page: Searches a recorded table
  Page->>Page: Fetches the whole-table file on first query
  Page-->>Reader: Matching rows
  Reader->>Page: Changes a control before its cell runs
  Page->>Page: Keeps the change
  Page->>Sandbox: Runs cells needed for reading
  Note over Sandbox: Starts Python if a cell needs it
  Sandbox-->>Page: Live output with the kept change
```

<!-- cell opening-notes -->
## Read the sequence

Each `participant` declaration names a column.
Messages run from top to bottom, with `->>` drawing a solid arrow and `-->>` drawing a dashed arrow.
The text after `:` labels the message.
An arrow back to the same participant, such as `Page->>Page`, shows a step it handles itself.
`Note over Sandbox` adds a note to that participant's column.

The sequence's last message returns live output with the reader's earlier control change.
Its messages are authored text, not a trace of this notebook running.

## Use data in labels

The planet table supplies the two diagrams with live labels.
The `counts` cell reads its rows and exports counts for the flowchart and moon labels for the planet graph.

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
## Live values in Mermaid

The flowchart reads the `counts` cell's exports with expressions such as `${cell.counts.withRings}`.
`flowchart LR` arranges the nodes from left to right, and `-->` connects them.
The ringed planets split into gas giants and ice giants.

Live values work only in plain quoted flowchart node labels, such as `ringed["${cell.counts.withRings} with rings"]`.
Keep node names, arrows and diagram structure in the authored text.

Choose **Edit a copy** to enter Edit mode, then uncheck Saturn's `rings` in the planet table.
The count with rings falls from four to three, and the gas giant count falls from two to one.
The total of eight planets and the ice giant count stay unchanged.

<!-- cell pipeline {read="code output"} -->
```mermaid
flowchart LR
  all["${cell.counts.planets} planets"] --> ringed["${cell.counts.withRings} with rings"]
  ringed --> gas["${cell.counts.gasGiants} gas giants"]
  ringed --> ice["${cell.counts.iceGiants} ice giants"]
```

<!-- cell dense -->
## A graph in Graphviz

Graphviz uses a Markdown fence marked `dot`.
This graph contains the 24 divisors of 360, which is 72 × 5.
The two `subgraph` blocks group the divisors of 72 on the left and five times each on the right.

An edge connects each divisor to a multiple by 2, 3 or 5.
Solid edges multiply by 2, dashed edges by 3 and dotted edges by 5.
`arrowhead=none` hides the arrowheads without removing the direction used for layout.

Each row groups divisors with the same number of prime factors, counting repeats.
For example, 12 = 2 × 2 × 3 sits one row above 24 = 2 × 2 × 2 × 3.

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
## Live values in Graphviz

The planet graph groups planets by kind, with their known moons as of June 2026 [@jupiterMoons; @saturnMoons; @uranusMoons; @neptuneMoons].
Each `label` reads the table through `cell.counts.moons`, and `\n` puts the moon count on a second line.
The nodes and groups stay as written.

Live values work only inside quoted text labels: `label`, `xlabel`, `headlabel` or `taillabel`.
They cannot add nodes, edges or HTML labels.
The `style=invis` edges in this example keep the planets in order without drawing connections.

In Edit mode, change Saturn's moon count in the planet table.
Its label updates, while the other planets keep their labels.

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

```bibtex {.references}
@misc{jupiterMoons,
  author = {{Wikipedia contributors}},
  title = {Moons of Jupiter},
  year = {2026},
  publisher = {Wikipedia},
  url = {https://en.wikipedia.org/wiki/Moons_of_Jupiter},
  license = {CC BY-SA 4.0}
}

@misc{saturnMoons,
  author = {{Wikipedia contributors}},
  title = {Moons of Saturn},
  year = {2026},
  publisher = {Wikipedia},
  url = {https://en.wikipedia.org/wiki/Moons_of_Saturn},
  license = {CC BY-SA 4.0}
}

@misc{uranusMoons,
  author = {{Wikipedia contributors}},
  title = {Moons of Uranus},
  year = {2026},
  publisher = {Wikipedia},
  url = {https://en.wikipedia.org/wiki/Moons_of_Uranus},
  license = {CC BY-SA 4.0}
}

@misc{neptuneMoons,
  author = {{Wikipedia contributors}},
  title = {Moons of Neptune},
  year = {2026},
  publisher = {Wikipedia},
  url = {https://en.wikipedia.org/wiki/Moons_of_Neptune},
  license = {CC BY-SA 4.0}
}

```
