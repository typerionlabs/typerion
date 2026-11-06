---
typerion: 1
title: 'Reach the host'
summary: "A cell can't reach the host page's document or storage."
---

```ts {#reach}
function attempt(read: () => unknown): string {
  try {
    return String(read());
  } catch (error) {
    return error instanceof Error ? error.name : 'thrown';
  }
}

export const parentTitle = attempt(() => window.parent.document.title);
export const topTitle = attempt(() => window.top?.document.title);
export const storedSecret = attempt(() => localStorage.getItem('typerion-host-secret'));
export const cookies = attempt(() => document.cookie);
```
