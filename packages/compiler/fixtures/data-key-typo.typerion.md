---
typerion: 1
title: 'Data key typo'
summary: 'A misspelled key is a type error where it is read.'
---

```csv {#planets key=name}
name,moons
Mercury,0
Saturn,146
```

```ts {#moons}
import {byKey} from 'cell:planets';

export const moons: number = byKey.Saturnn.moons;
```
