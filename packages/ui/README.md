# @typerionlabs/ui

Typerion's design system: tokens, fonts, recipes and the primitive components. Each primitive wraps
React Aria and sets the shared defaults once, such as touch targets, focus rings and the tooltip on an
icon-only control. The editor and the apps build on it, and the runtime reads only its plain-data
`./palette` and its font files.

Run `bun run storybook` from the repository root to try the components. See
[presentation](../../docs/presentation.md) for app composition and
[Extending the app](../../docs/extending.md) for host extension points. The [fonts README](fonts/README.md)
covers the font files and first-paint geometry.

## Storybook

Give each interaction or lifecycle state its own story. Keep look and size comparisons together, with
a visible caption on every sample. Each component has one entry, sorted alphabetically.

`Steps` shows its generic progress states with a sample calculation, unrelated to publishing.

## Inline metadata

Put `InlineSeparator` between metadata items, with no spaces from the caller. It keeps one space on
each side of the dot in both inline and flex rows.

## Choice pills

`ChoicePills` and `MultiChoicePills` wrap options within their column. A long label wraps inside its
pill, including unspaced text, without truncation. Pills grow vertically and keep their selection,
keyboard focus ring and 44 px touch reach on coarse pointers.

`MultiChoicePills` presents independent checkbox choices. Its `value` and `onChange` use arrays of
option values, with an empty array when nothing is selected.

## Streamed card galleries

`ReservedCardGrid` takes the complete `cards` list. It sends inert sizing frames before the visible
`CardGrid`, using `Card`'s text and preview rules and shared subgrid tracks. Later HTML, images and
hydration can't add rows or stretch an earlier card when a taller neighbor arrives. The sizing frames
contain no links, images or live regions.

`cardPair` matches two `card.min` widths and `cardGrid.gap`. Update it when either token changes.

## Streamed slider headers

`Slider` and `RangeSlider` reveal their header once their native range input has been parsed. The
input follows the complete header. A streamed value never paints alone and then jumps left when Reset
arrives. CSS owns this guard, so it works with scripts disabled too.

## Menu labels

`MenuItem` wraps action labels. With `labelOverflow="truncates"` it truncates data labels. Stories
render each overflow variant explicitly, so Panda extracts both even when a Storybook control picks the
variant at runtime.

A menu trigger regains focus on close. After hydration, React Aria's `data-focus-visible` controls its
ring: pointer selection shows none, while keyboard selection and Escape keep it. Native early controls
keep their keyboard ring before hydration. Other focused controls keep native `:focus-visible`,
including focus adopted during lazy loading.

## Tab bars

`TabBar` keeps native radio selection and CSS-switched panels working before hydration.

**Hover and focus.** An unselected tab uses `hoverTint` and strengthens `text.muted` to `text`. The
selected tab has no hover fill. The tint fills the tab's slot through the baseline, with the same fully
rounded `radii.control` corners as quiet buttons. There is no hover line, and no fade on selection.
Hover is gated to devices that hover. Forced colors replace the tint with a dotted neutral contour.
Keyboard focus keeps its solid inset `focusRing`.

**The underline.** After hydration, the selected tab's CSS-painted underline slides with
`durations.short` (150 ms) and the `out` easing. The bar exposes these as `--tab-slide-duration` and
`--tab-slide-easing`.

- Web Animations owns the transform. The indicator has no CSS transition.
- Reduced motion supplies a zero duration and skips the slide.
- An interrupted slide starts at the visible ink. The destination comes from the unanimated tab's
  layout box.
- The animated endpoint is an explicit identity transform with matching functions. A `none` endpoint
  rolled back on the last frame in WebKit, even while the animation clock advanced normally.
- The `accent` border maps to a system color in forced colors.
- Selection changes reposition the indicator, including native arrow keys and an optional controlled
  `value` and `onChange`. Resizing jumps to the new geometry. The native selected border supplies first
  paint and the no-script fallback.

**Layout.** Each panel takes its own content height, so switching tabs can move the next cell. The bar
keeps its box throughout the underline's motion. Tabs wrap when space runs out and keep 44 px touch
targets through the shared invisible touch reach. Adjacent tabs have no inline gap: each owns half the
former gap in its padding, except at the outer edges. Label positions and the bar's box are unchanged.
The underline measures the whole slot.

## Sheets

Once a `Sheet` starts closing, the page receives the next swipe while the exit slide finishes. Its
retained content is inert during exit, and a late autofocus can't take focus from someone typing on the
page. The edge slide and its reduced-motion path are unchanged.

The scroll guard follows a finger through native pointer cancellation. It keeps a completed offscreen
gesture until React Aria requests the close, even when `scrollend` arrives first. Programmatic scrolls
still restore the open sheet to its edge.

## Side panels

`SidePanel` docks below the app's `pageBar` and reaches the viewport's bottom. Its fullscreen story
includes that header to fill the panel's offset, as in the app. On phones it uses `Sheet`.

## Dialog motion and focus

**Focus.** `Dialog` and `Sheet` focus the first enabled, visible control when they open. Explicit
autofocus, such as an `AlertDialog`'s safe Cancel action, takes precedence. With no available control,
the named dialog container keeps focus. Keyboard focus shows without moving content. Pointer and touch
openings draw no keyboard focus ring. Initial focus doesn't open a control's tooltip. Hovering, or
leaving and returning with Tab, shows it as usual. Escape closes the overlay and returns focus to its
opener.

**Motion.** Centered `Dialog` and `AlertDialog` surfaces fade and scale from 0.98 over
`durations.dialog` (200 ms), with no translation. Backdrops fade for the same duration, and closing
takes the same time. React Aria keeps the nodes until the exit completes. A closing surface is inert and
ignores presses: a click during the fade reaches the page. Reduced motion removes transitions and keeps
the scale at 1.

**Mounting.** Keep a controlled dialog mounted and change `isOpen` through `onOpenChange`. A
conditional owner uses `useDialogPresence(request)`: render its retained `request`, pass its `key`,
`isOpen` and `onExited`, and clear the active request at once on close. React Aria removes the surface
before `onExited` releases its content. A repeat press during exit gets a fresh dialog instead of
waiting for the fade.

## Tooltip timing

`Tooltip` waits 300 ms on a cold hover and opens at once on keyboard focus. React Aria owns the global
hover sequence: neighbors open with no delay or animation, leaving waits 200 ms before the exit, and a
fixed 500 ms cooldown restores the full hover delay. A press closes it at once.

Cold entry and normal exit use `durations.tooltip` (120 ms), fading and scaling between 0.98 and 1
around the anchor facing the trigger. Opacity uses `easings.reveal` and scale uses
`easings.tooltipScale`. Dialogs use `easings.dialog` for scale, backdrop and exit. Reduced motion
removes transitions. None of these transitions changes layout.

## Keyboard shortcuts

`readKeyboardPlatform` from `@typerionlabs/ui/keyboard-platform` resolves the platform for both
browsers and requests. In a browser it follows CodeMirror's `Mod` resolution. For a request it prefers
`Sec-CH-UA-Platform`, then the User-Agent. An unknown platform uses Control. Pass the result to TanStack
Hotkeys and frame parsers. `readModifierKey` supplies the visible or spoken modifier.

Root loaders pass the request's platform through `KeyboardPlatformProvider` and the document's
`data-keyboard-platform`. Shortcut labels and `aria-keyshortcuts` then agree through hydration.

Static reader HTML uses `ModifierKey`'s overlapping labels, sized for the wider one. When no request
platform was supplied, `KEYBOARD_PLATFORM_SCRIPT` selects the label before paint. It changes only the
document attribute, never the markup React hydrates.

## Native press ownership

- `NativeButton` and `NativeIconButton` adopt one queued early press through `EarlyButton`.
- `ScriptIconButton` leaves early presses to the page's bootstrap script, and can handle live presses
  with `onPress`.
- `IconButtonStandIn` queues presses for its replacement and never handles them itself. It requires
  the replacement's stable `id` and `earlyAction` key.

All three icon controls contain the same native face and tooltip. Changing ownership doesn't change
their markup, geometry or accessible name.

A host replacing a fragment painted on its own calls `forwardEarlyPress(source, replacement)` after
owner admission and the DOM handoff. It consumes the original press once and keeps its input modality.
Give each painted fragment a unique id prefix. Otherwise a later fragment can reuse a retired control's
capture key.

## Pending buttons

`Button` and `IconButton` use React Aria's `isPending`. The control stays focusable, ignores presses
and keeps its accessible name. `aria-busy` marks the work while React Aria announces the transition.

- A spinner replaces each icon in its existing SVG box as soon as the pending state commits, in the
  same frame as the dimming. There is no appearance delay or minimum display time.
- Labels and neighboring controls never move.
- A label-only button keeps its label and dims, with no indicator and no extra space.
- Under reduced motion, the spinner stays still.
- Dependency version menus put loading feedback inside the popover and keep their trigger quiet.

`PendingLabel` takes `status="pending"`, `"complete"` or `"settled"`: a spinner, a decorative check
mark or its idle `glyph`, all in the same fixed slot.

- In a button, the indicator comes before the words. Pass a natural action glyph where one exists.
  Without one, equal room on both sides centers the words.
- Outside a button, the slot comes after the words, and their leading edge stays flush with nearby
  content.
- Indicators swap without moving the label or neighboring controls.
- The caller owns the words and the announcement. Use `Button`'s `isPending` for ordinary action
  progress.

## Floating notices

`spacing.floating.mainCenter` centers viewport-level notices on the main area. The shell sets
`--main-area-start` on the document only while a sidebar is docked, from its current
`--sidebar-width`. A closed, peeked, phone or hidden sidebar leaves it unset. A page without a painted
shell centers on the window. Navigation progress, code-load recovery and Vim status panels share this
position without reserving page space.

## Copy blocks

`CopyBlock` shows selectable text with a quiet copy button, the same on every block. Pass `text` and
an optional accessible `label`. A check mark confirms a copy, and a visually hidden polite live region
announces it once. Success reserves no space and moves no content. A refused copy adds a visible message
below the block with manual-copy instructions.

`CopyLinkBlock` puts an address link in the same surface, with the same clipboard feedback. Pass `url`
and an optional copy `label`. The address opens in a new tab and wraps at URL boundaries, breaking
inside long segments when needed. Its accessible name and clipboard value keep the full URL. The copy
control stays at the top right. On coarse pointers, both targets are at least 44 px.

## Skeletons and cached content

Prefer real content from a cache, a recording or a finished load, and refresh behind it. When the
answer is known to be empty, show the existing empty state, never a skeleton. Use a skeleton only when
the answer is unknown, its shape is known and the wait is noticeable, about 300 ms. A shorter wait
shows nothing special.

**`Skeleton`** from `@typerionlabs/ui` draws a `line` or `block`.

- A line inherits the text's font and line height.
- `width` accepts `menu`, `icon` or `control.md`. `height` accepts `file.lines`, `icon` or
  `control.md`. Leave both out to fill the parent at one text line. `fraction` accepts `half`,
  `twoThirds` or `threeQuarters`.
- `motion="none"` turns off the opacity pulse, as reduced motion does on its own.
- The `border` and `row` tokens supply the color and radius in every mode.
- Shapes reserve their boxes at once but appear only after 300 ms.
- Shapes are inert, ignore pointer events and are hidden from assistive technology.

Compose surfaces in the owning component's layout. Storybook shows the primitive under `UI/Skeleton`
and the real row composition under `Editor/SidebarPendingRows`. The primitive's story doesn't invent a
notebook layout.

**Pending forms.** Each component owns its pending form, built from the same layout rules as its real
form. Test that swapping pending for real moves no shared box by more than 1 px. Unknown notebook
content can't reserve its final height, but its column width and known title can stay fixed.

- A pending row's container must be inert too, or its loaded-row hover, focus and pressed styles can
  activate.
- Draw the brand, the section label and a working sidebar toggle at once. New notebook and Open
  notebook keep their native faces and queue an early action until the host can adopt it. A control
  that looks ready must work: it never ignores a press or flashes disabled while code loads.
- Only unknown notebook titles and host-specific corner content use shapes, in their final boxes.
- Mark the loading container `aria-busy`, and announce only where the design already announces. An
  indeterminate progress bar would add a second named loading widget rather than describe the region
  being updated.

**`DraftPending`** from `@typerionlabs/editor/app` shares that pending form with hosts that check
access before mounting the editor. Give it the notebook id and its store, and it shows the known list
title.

- The known title and its chevron appear together, in the menu trigger's final color and typography.
- A store's public summary cache can paint that title and reserve its edited-time text before
  hydration.
- Run all, Dependencies and the mode switch reserve their disabled forms while the notebook opens.
  Hosts reserve their primary control through `slots.pendingDraftAction`, without an editor action API.
- The save line reserves its room without claiming a save. Once the source is known, pass
  `notebook={{title, summary}}` to keep the heading through Markdown preparation.

**Snapshots.** Set the store's `draftSnapshotKey` to a stable, owner-scoped namespace to keep heading
and cell snapshots in this tab, apart from any public summary cache.

- Heading snapshots keep unsaved titles and wrapping descriptions still on reload and when returning
  from the sidebar.
- A visual-only cell snapshot paints the known body before the editor loads, instead of flashing
  skeletons. It restores only safe text and layout, never executable content, resource URLs, editable
  controls, or floating tooltips and popovers.
- The stored notebook and the recovery journal stay authoritative.
- An unknown body shows its placeholders at once and keeps them until the first cells mount.
- Snapshots survive navigation within the tab and stay isolated by notebook and owner.

## Progress steps

`Steps` from `@typerionlabs/ui` shows a labeled, ordered list of `{label, state}` entries. States are
`not-started`, `in-progress`, `done` and `failed`. A failed entry also needs a `message` that explains
the failure and the way out. The current step uses React Aria's indeterminate progress pattern and
`aria-current="step"`. Marker changes keep every row's geometry. The caller owns live announcements, so
progress is spoken once, not by two live regions.

## Links

- `NewTabLink` contains the shared link face, an up-right arrow and a spoken "opens in a new tab"
  suffix. It fixes `target="_blank"` and always adds `noopener` to any relationship metadata.
- `Link` stays in the tab for a path, a same-origin address, `mailto:` and `tel:`. For any other origin
  it becomes a `NewTabLink`, with no caller flags. Both share the same look and placement options.
- `ButtonLink` follows the same rule, and also opens a new tab when given `target="_blank"`.
- `PageOriginProvider` names the page's own origin, and the server and the browser render the same
  links. Without it, `Link` uses `location.origin`, and on a server every absolute web address counts
  as another origin. `checkIsOtherOrigin(href, pageOrigin)` is that rule.
- `NEW_TAB_HINT_HTML` from `./new-tab` draws the arrow and hint for a link written as HTML.
- `LinkProvider` accepts `prepareHref(href): string` for outgoing addresses at click time. `Link`,
  `NewTabLink` and `ButtonLink` use it for ordinary, modifier, middle-button and keyboard activation.
  Rendered and copied addresses stay unchanged. Return the original address for a link that needs no
  preparation.

For a receiving site, `createThemeScript({fragmentKey})` replaces `THEME_SCRIPT` in the same head
script slot. Its last matching fragment field pins `light` or `dark` before paint, and `replaceState`
removes it. Other fragment fields, the query and history state survive. An unknown choice leaves the
saved theme alone. Without `fragmentKey`, the script leaves fragments alone.

## Checkbox and radio controls

`Checkbox` and `Radio` keep their drawn size while their touch press areas reach at least 44 px in
both directions. Table pick columns leave room for that reach without overlapping the next header.
Fine-pointer layouts are unchanged. A link inside a visible label keeps its own navigation.

## Slider controls

`Slider` and `RangeSlider` accept `isDisabled`. While disabled, they need no `onChange`. Their thumbs,
typed values and Reset stay unavailable, and the layout doesn't change. Disabling discards pending
typing and gestures, including a touch begun before hydration. Enabling needs a fresh move and never
replays an early move or a value the owner refused.

Put `EARLY_INPUT_SCRIPT` in the page's head to keep native input across hydration. Hydration ownership
follows each DOM control, not its id: a freshly painted reader can reuse the previous reader's ids and
still adopt its own early input.

Horizontal sliders use `touch-action: pan-y` on their track and thumbs.

- A swipe that starts mostly vertical, anywhere on a single or paired slider, scrolls the page without
  changing the value.
- A drag that starts horizontally keeps editing through later vertical drift.
- A released tap sets the value, including a tap on the track.
- Keyboard and mouse input are unchanged.

`controlGestures.touch.spec.ts` checks vertical scrolling, track taps, and the published Python
example's control and output. `controlAnchor.spec.ts` checks horizontal-first dragging through drift
while reactive output changes height.

Losing the window or changing page visibility ends a slider drag, and returning needs a fresh press.
The same loss releases a dismissed `Toggletip`'s outside-click guard. The next activation still works.

## File fields

`FileField` is the drop zone with the current files, Replace and Remove. `FileButton` contains the same
native picker and choice checks, but shows only its label, an optional glyph and a refusal message. It
takes no current value, `labelId` or `presentation`. Use `aria-describedby` to connect an existing
explanation to the button.

Pass `isDisabled` to either while an operation is pending. Choosing, dropping, pasting and Remove stay
unavailable, and `FileField` keeps its current files.
