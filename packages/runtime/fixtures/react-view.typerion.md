---
typerion: 1
title: 'React view'
summary: 'Lock-pinned JSX, live signals and run-scoped React roots.'
---

Change the slider without restarting the React counter. Increment keeps local React state, and Replace
renders through the same root. Reset retires the root and starts a fresh counter.

```ts {#controls}
import {slider, toggle} from 'typerion:input';

export const amount = slider({min: 0, max: 10, value: 2});
export const reset = toggle({value: false, label: 'Reset counter'});
export function report(text: string) {
  console.log(text);
}
```

```ts {#panel}
import {useEffect, useLayoutEffect, useState, version} from 'react';
import {mount, useSignal} from 'typerion:react';
import {view} from 'typerion:view';
import {amount, reset, report} from 'cell:controls';

reset.get();

function Counter() {
  const value = useSignal(amount);
  const [clicks, setClicks] = useState(0);
  useEffect(() => {
    report('React mounted');
    return () => report('React unmounted');
  }, []);
  useLayoutEffect(() => {
    report(view.querySelector('output')?.textContent ?? '');
  }, [value, clicks]);
  return <section>
    <p>React {version}: <output aria-label="Signal value">{value}</output>, clicks {clicks}</p>
    <button onClick={() => setClicks(clicks + 1)}>Increment</button>
    <button onClick={() => mount(<Counter />)}>Replace</button>
  </section>;
}

mount(<p>Replaced before commit</p>);
mount(<Counter />);
```

```html {for=panel}
<div data-view></div>
```

```toml {.lock}
[npm]
react = "19.2.0"
react-dom = "19.2.0"
```
