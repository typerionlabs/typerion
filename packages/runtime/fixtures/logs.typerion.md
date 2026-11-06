---
typerion: 1
title: 'Logs'
summary: "A cell's log reaches the host in batches, its newest lines first to go, and a cell may name its own console."
---

```ts {#chatty}
for (let index = 0; index < 100_000; index += 1) {
  console.log(`line ${index}`);
}
setTimeout(() => console.debug('after it finished'));

export const isDone = true;
```

```ts {#quiet}
const prefix = 'to ',
  console = {log: (text: string) => `${prefix}${text}`};

export const said = console.log('itself');
```

```ts {#quoted}
export const snippet = `
const console = undefined;`;

console.info('still the cell’s own');
```
