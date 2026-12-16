# @typerionlabs/ui

Typerion's design system: tokens, fonts, recipes and the primitive components. Each primitive wraps
React Aria and sets the shared defaults once, such as touch targets, focus rings and the tooltip on an
icon-only control. The editor and the apps build on it, and the runtime reads only its plain-data
`./palette` and its font files.

```tsx
import {Button} from '@typerionlabs/ui';

<Button onPress={save} isPending={isSaving}>
  Save
</Button>;
```

Run `bun run storybook` from the repository root to try every component. Each component's props,
stories and tests show its contract. [Presentation](../../docs/presentation.md#design-system-components)
lists the rules that reach past one component, and the [fonts README](fonts/README.md) covers the font
files.

## Rules

**Nothing moves.** A component's pending, loading and loaded forms share one layout, and swapping them
moves no box. Tooltips, spinners, copy confirmations and hover tints never change layout. Test the
swap.

**Real content before skeletons.** Show cached or recorded content and refresh behind it. Show the
empty state when emptiness is known. Use `Skeleton` only for an unknown answer with a known shape and a
noticeable wait. It appears after 300 ms.

**A control that looks ready works.** Native early controls, such as `NativeButton` and the sliders,
queue a press or input made before hydration and hand it over. Put `EARLY_INPUT_SCRIPT` in the page's
head. A host that replaces a painted fragment calls `forwardEarlyPress(source, replacement)`.

**Touch and hover.** Touch targets reach 44 px on coarse pointers without changing the drawn size.
Hover styles apply only on devices that hover. Sliders scroll the page on a mostly vertical swipe.

**Focus.** Dialogs and sheets focus their first enabled control and return focus to the opener on
close. A keyboard focus ring shows only for keyboard input. Opening by pointer or touch draws none.

**Motion.** Transitions use the `durations` and `easings` tokens. Reduced motion removes them.

**Links.** `Link` opens another origin in a new tab, with the arrow and spoken hint. On a server, wrap
the page in `PageOriginProvider`. Server and browser then agree on which links are external.

**Keyboard labels.** `readKeyboardPlatform` resolves Control or Command for both browsers and requests.
Root loaders pass it through `KeyboardPlatformProvider`. Labels then match through hydration.

**Stories.** Give each interaction or lifecycle state its own story. A story that compares looks or
sizes labels every sample.
