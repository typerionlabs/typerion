---
typerion: 1
title: 'View canvas'
summary: 'A view draws in the theme the page shows, with a legend in the same inks.'
---

```ts {#sketch}
import {canvas, legend, theme} from 'typerion:view';

const seen = {blue: '', paper: ''};
canvas(scene => {
  seen.blue = scene.color('blue');
  seen.paper = scene.paper;
});
legend([{ink: 'blue', label: 'the water'}]);

export const drawn = `${theme.get()} ${seen.blue} ${seen.paper}`;
```

```html {for=sketch}
<canvas data-view width="100" height="50"></canvas>
```
