---
typerion: 1
title: 'Tall view'
summary: 'A view millions of pixels tall, and a height forged from the runtime frame.'
---

```ts {#tall}
const DEFAULT_FRAME_WIDTH = 300;
window.parent.postMessage(
  {channel: 'typerion-runtime', type: 'view-size', width: DEFAULT_FRAME_WIDTH, height: 1},
  '*'
);

export const isTall = true;
```

```html {for=tall}
<div style="height: 10000000px"></div>
```
