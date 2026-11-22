---
typerion: 1
title: "Diagrams"
summary: "Everything a diagram can show, in Mermaid and Graphviz, with an example of each."
---

<!-- cell intro -->
Draw diagrams in text cells and put live values in their labels. Start with
[Text cells](/examples/text-cells) if Markdown fences or live values are new to you.

Use Mermaid for sequences and flowcharts, or Graphviz for dense graphs. Each example shows its
source above the diagram.

<!-- cell sequence -->
## A sequence, in Mermaid

A sequence diagram shows messages in order. Here a reader searches a recorded table and changes a
control before those cells have run live.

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
The page arrives with recorded values and controls, plus figure sizes that reserve space while
drawings load. Cell code runs on the sandbox's separate origin as cells approach the screen or other
cells need their exports.

A recorded table can answer a search before its cell runs live. On its first query, the page fetches
the whole table as a file and searches it locally. Later queries reuse that file.

A control change made before its cell runs stays visible and is applied when the live control is ready.
Python starts when a cell needs it, including through an imported notebook.
On a fast connection with data saving off, the page can prepare Python after load and idle when a
Python-dependent section approaches.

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
diagram follows the table. Choose **Edit a copy** and uncheck Saturn's `rings` to watch both counts change.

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

The planets are grouped by kind, with their known moons as of June 2026 [@jupiterMoons; @saturnMoons; @uranusMoons; @neptuneMoons].
The nodes and groups are written in the fence, while the labels read the table through `cell.counts.moons`.
In **Edit a copy**, change Saturn's moon count and watch its label follow.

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
