---
typerion: 1
title: 'Data cell types'
summary: 'A TypeScript cell reads a data cell as typed rows.'
---

```csv {#planets key=name set="kind" types="moons:number"}
name,kind,moons,found,ringed
Mercury,rocky,0,,no
Saturn,giant,146,1610-01-01,yes
```

```ts {#rings}
import {byKey, rows} from 'cell:planets';
import type {Row} from 'cell:planets';

const saturn: Row = byKey.Saturn;
const kinds: readonly Row['kind'][] = rows.map(row => row.kind);
const names: readonly Row['name'][] = ['Mercury', 'Saturn'];
export const ringed = rows.filter(row => row.ringed).map(row => row.found?.getUTCFullYear() ?? saturn.moons);
export const summary = `${names.length} planets, ${kinds.length} kinds`;
```
