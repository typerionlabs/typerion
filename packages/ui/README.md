# @typerionlabs/ui

Component contracts for workspace consumers. Run `bun run storybook` from the repository root to try the components. See [presentation](../../docs/presentation.md) for app composition and [editor hosts](../../docs/extending.md) for extension points.

## Inline metadata

Use `InlineSeparator` between metadata items, without spaces in the caller. It preserves one space on
each side of the dot in both inline and flex rows.

## Choice pills

`ChoicePills` and `MultiChoicePills` wrap options within their column. Long labels wrap inside a pill,
including unspaced text, without truncation. Pills grow vertically and retain their selection,
keyboard focus ring and 44 px touch reach on coarse pointers.

## Streamed card galleries

`ReservedCardGrid` takes the complete `cards` list. It sends inert sizing frames before the visible
`CardGrid`, using `Card`'s text and preview rules and shared subgrid tracks. Later HTML, images and
hydration cannot add rows or stretch an earlier card when its taller neighbour arrives.
The sizing frames contain no links, images or live regions. `cardPair` matches two `card.min` widths
and `cardGrid.gap`. Keep that threshold aligned when changing those tokens.

## Streamed slider headers

`Slider` and `RangeSlider` reveal their header once their native range input has been parsed.
The input follows the complete header, so a streamed value never paints alone and jumps left when
Reset arrives. CSS owns this guard, including with scripts disabled.

## Storybook examples

Give each interaction or lifecycle state its own story. Keep look and size comparisons together,
with a visible caption for every sample. Each component has one alphabetically sorted entry.

`Steps` uses a sample calculation to show its generic progress states, independent of publishing.

## Menu labels

`MenuItem` wraps action labels and truncates data labels with `labelOverflow="truncates"`.
Stories render each overflow variant explicitly so Panda extracts both, including when a Storybook
control chooses the variant at runtime.

Menu triggers regain focus on close. React Aria's `data-focus-visible` controls their ring after
hydration, so pointer selection stays quiet while keyboard selection and Escape retain the ring.
Native early controls keep their keyboard ring before hydration. Other focused controls retain native
`:focus-visible`, including focus adopted during lazy loading.

## Tab bars

`TabBar` keeps native radio selection and CSS-switched panels working before hydration. Unselected
tabs use `hoverTint` and strengthen `text.muted` to `text`, with no hover fill on the selected tab.
The tint fills the tab's slot through the baseline, with the same fully rounded `radii.control`
corners as quiet buttons. There is no hover line or fade on selection. Hover is gated to devices
that hover. Forced colors replace the tint with a dotted neutral contour. Keyboard focus keeps its
solid inset `focusRing`.
After hydration, the selected tab's CSS-painted underline slides with `durations.short` (150 ms) and
the `out` easing. The bar exposes these tokens as `--tab-slide-duration` and `--tab-slide-easing`.
Web Animations owns the transform, with no CSS transition on the indicator. Reduced motion supplies
a zero duration and skips the slide. Interrupted slides start at the visible ink, while the destination
comes from the unanimated tab's layout box. The `accent` border maps to a system color in forced colors.
The animated endpoint is an explicit identity transform with matching functions. A `none` endpoint
caused a last-frame rollback in WebKit even while the animation clock advanced normally.

Each panel takes its own content height, so switching tabs can move the next cell. The bar keeps its
box throughout the underline's motion. Tabs wrap when space runs out and retain 44 px touch targets
through the shared invisible touch reach. Selection changes, including native arrow keys and optional
controlled `value`/`onChange`, reposition the indicator. Resizing jumps to the new geometry. The native
selected border supplies first paint and the no-script fallback.
Adjacent tabs have no inline gap. Each owns half the former gap in its padding, except at the
outer edges, preserving label positions and the bar's box. The underline measures the whole slot.

## Sheets

Closing a `Sheet` lets the page receive its next swipe while the exit slide finishes. Its retained
content is inert during exit, so late autofocus cannot take focus from someone typing on the page.
The existing edge slide is preserved, including its reduced-motion path.

The scroll guard follows a finger through native pointer cancellation and retains a completed
offscreen gesture until React Aria requests the close, even when `scrollend` arrives first.
Programmatic scrolls still restore the open sheet to its edge.

## Side panels

`SidePanel` docks below the app's `pageBar` and reaches the viewport's bottom. Its fullscreen story
includes that header so the panel's offset is occupied, as it is in the app. On phones it uses `Sheet`.

## Dialog motion and focus

`Dialog` and `Sheet` focus the first enabled, visible control when they open. Explicit autofocus
(such as an `AlertDialog`'s safe Cancel action) takes precedence. With no available control, the
named dialog container keeps focus. Keyboard focus is visibly indicated without moving content.
Pointer and touch openings do not draw a keyboard focus ring.

Initial focus does not open a control's tooltip. Hover or leaving and returning with Tab shows it
normally. Escape closes the overlay and returns focus to its opener.

Centered `Dialog` and `AlertDialog` surfaces fade and scale from 0.98 over `durations.dialog`
(200 ms), with no translation. Backdrops fade for the same duration. Closing uses the same duration,
and React Aria retains the nodes until exit completes. Closing surfaces are inert and ignore presses,
so a click during the fade reaches the page. Reduced motion removes transitions and keeps scale at 1.

Keep a controlled dialog mounted and change `isOpen` through `onOpenChange`. Conditional owners use
`useDialogPresence(request)`: render its retained `request`, pass its `key`, `isOpen` and `onExited`,
and clear the active request immediately on close. React Aria removes the surface before `onExited`
releases its content. A repeat press during exit gets a fresh dialog instead of waiting for the fade.

## Tooltip timing

`Tooltip` waits 300 ms on a cold hover and opens immediately on keyboard focus. React Aria owns
the global hover sequence: neighbors open without a delay or animation, leaving waits 200 ms
before exit, and its fixed 500 ms cooldown restores the full hover delay. A press closes immediately.

Cold entry and normal exit use `durations.tooltip` (120 ms), fading and scaling between 0.98
and 1 around the trigger-facing anchor. Opacity uses `easings.reveal`, scale uses
`easings.tooltipScale`, and dialogs use `easings.dialog` for scale, backdrop and exit.
Reduced motion removes transitions. None of these transitions changes layout.

## Keyboard shortcuts

`readKeyboardPlatform` from `@typerionlabs/ui/keyboard-platform` resolves both browsers and requests.
Browsers follow CodeMirror's `Mod` resolution. Requests prefer `Sec-CH-UA-Platform`, then the
User-Agent, and unknown platforms use Control. Pass the result to TanStack hotkeys and frame parsers.
`readModifierKey` supplies the visible or spoken modifier.

Root loaders pass the request platform through `KeyboardPlatformProvider` and the document's
`data-keyboard-platform`, so shortcut labels and `aria-keyshortcuts` agree through hydration.
Static reader HTML uses `ModifierKey`'s overlapping labels, sized for the wider one.
`KEYBOARD_PLATFORM_SCRIPT` selects that label before paint when no request platform was supplied.
It changes only the document attribute, never the markup React hydrates.

## Native press ownership

`NativeButton` and `NativeIconButton` adopt one queued early press through `EarlyButton`.
`ScriptIconButton` leaves early presses to the page's bootstrap script and optionally handles live
presses with `onPress`. `IconButtonStandIn` queues presses for its replacement, never handles them
itself, and requires the replacement's stable `id` and `earlyAction` key.
All three icon controls contain the same native face and tooltip, so changing ownership does not
change their markup, geometry or accessible name.

Hosts replacing an independently painted fragment use `forwardEarlyPress(source, replacement)` after
owner admission and DOM handoff. It consumes the original press once and keeps its input modality.
Give each painted fragment a unique ID prefix, so a later fragment cannot reuse a retired control's
capture key.

## Pending buttons

`Button` and `IconButton` use React Aria's `isPending`: the control stays focusable, ignores presses,
and retains its accessible name. `aria-busy` marks the work while React Aria announces the transition.
A spinner replaces each icon in its existing SVG box as soon as the pending state commits, in the same
frame as dimming. There is no appearance delay or minimum display time. Labels and neighboring controls
never move. Dependency version menus put loading feedback inside the popover and keep their trigger quiet.
Label-only buttons keep their label and dim without adding an indicator or reserving extra space.
Under reduced motion, a button's spinner stays still.

`PendingLabel` takes `status="pending"`, `"complete"` or `"settled"`: a spinner, a decorative check mark
or its idle `glyph`, all in the same fixed slot. Buttons keep the indicator before the words. Pass a
natural action glyph where one exists. Without one, equal room on both sides centers the words. Text
statuses outside buttons put the slot after the words, keeping their leading edge flush with nearby
content. Indicators swap without moving the label or neighboring controls.
The caller owns the words and announcement. Use `Button`'s `isPending` for ordinary action progress.

## Floating notices

`spacing.floating.mainCenter` centers viewport-level notices on the main area. The shell sets
`--main-area-start` on the document only while a sidebar is docked, using its current `--sidebar-width`.
Closed, peeked, phone and hidden sidebars leave it unset. Pages without a painted shell center on the window.
Navigation progress, code-load recovery and Vim status panels share this position without reserving
page space.

## Copy blocks

`CopyBlock` shows selectable text with a quiet copy button. Every block uses the same button treatment.
Pass `text` and an optional accessible `label`. A check mark confirms a successful copy, and a
visually hidden polite live region announces it once. Success reserves no feedback space and moves
no content. A refused copy adds a visible message below the block with manual-copy instructions.

`CopyLinkBlock` composes that same surface and clipboard feedback around an address link.
Pass `url` and an optional copy `label`. The address opens in a new tab and wraps at URL boundaries,
with breaks inside long segments when needed. Its accessible name and clipboard value retain the
full URL. The copy control stays at the top right. On coarse pointers, both targets are at least 44 px.

## Skeletons and cached content

Prefer real content from a cache, a recording or a finished load, and refresh behind it.
When the answer is known to be empty, show the existing empty state, never a skeleton.
Use a skeleton only when the answer is unknown, its shape is known and the wait is noticeable
(about 300 ms). Shorter waits show nothing special.

`Skeleton` from `@typerionlabs/ui` draws a `line` or `block`. Lines inherit the text's font
and line height. `width` accepts `menu`, `icon` or `control.md`. `height` accepts `file.lines`, `icon`
or `control.md`. Omit them to fill the parent at one text line. `fraction` accepts `half`, `twoThirds`
or `threeQuarters`. Compose surfaces in the owning component's layout. `motion="none"` disables the
opacity pulse, as reduced motion does automatically. Existing `border` and `row` tokens supply the color and radius in every mode.
Shapes reserve their boxes immediately but become visible only after 300 ms.
Storybook shows the primitive under `UI/Skeleton` and the real row composition under
`Editor/SidebarPendingRows`, rather than inventing a notebook layout in the primitive's story.

Shapes are inert, ignore pointer events and are hidden from assistive technology. A pending row's
container must also be inert so its loaded-row hover, focus and pressed styles cannot activate.
Draw the brand, section label and working sidebar toggle immediately. New notebook and Open notebook
keep their native faces and queue an early action until the host can adopt it. A known control must
work when it looks ready, not ignore a press or flash disabled during code loading. Only unknown
notebook titles and host-specific corner content use shapes, in their final boxes. Mark the loading content container
`aria-busy`, and keep announcements only where the design already announces them. An indeterminate
progress bar would add a second named loading widget rather than describe the region being updated.
Each component owns its pending form, built from the same layout rules as its real form.
Test that swapping pending for real moves no shared box by more than 1 px. Unknown notebook
content cannot reserve its final height, but its column width and known title can stay fixed.
`DraftPending` from `@typerionlabs/editor/app` shares that pending form with hosts that check access
before mounting the editor. Give it the notebook id and its store so it can show the known list title.
Its known title and chevron appear together, in the menu trigger's final color and typography.
A store's public summary cache can paint that title and reserve its edited-time text before hydration.
Run all, Dependencies and the mode switch reserve their disabled forms while the notebook opens.
Hosts reserve their primary control through `slots.pendingDraftAction`, without an editor action API.
The save line reserves its room without claiming a save. Once its source is known, pass
`notebook={{title, summary}}` to keep the heading through Markdown preparation.
Set the store's `draftSnapshotKey` to a stable owner-scoped namespace to keep heading and cell
snapshots in this tab, independently of any public-summary cache. Heading snapshots keep unsaved
titles and wrapping descriptions still on reload and sidebar return visits. A visual-only cell
snapshot paints the known body before the editor loads, instead of flashing skeletons. It restores
only safe text and layout, never executable content, resource URLs, editable controls or floating
tooltips and popovers. The stored notebook and recovery journal remain authoritative. Unknown bodies
show their placeholders immediately and keep them until the first cells mount. Snapshots survive
navigation within the tab and remain isolated by notebook and owner.

## Progress steps

`Steps` from `@typerionlabs/ui` shows a labeled, ordered list of `{label, state}` entries.
States are `not-started`, `in-progress`, `done` and `failed`. A failed entry also requires a
`message` explaining the failure and recovery. The current step uses React Aria's indeterminate
progress pattern and `aria-current="step"`. Marker changes keep every row's geometry.
The caller owns live announcements, so progress is spoken once rather than by two live regions.

## Links

`NewTabLink` contains the shared link face, an up-right arrow and a spoken “opens in a new tab”
suffix. It fixes `target="_blank"` and always appends `noopener` to any relationship metadata.
`Link` stays in the tab for a path, a same-origin address, `mailto:` and `tel:`, and becomes a
`NewTabLink` for any other origin, with no caller flags. Both share the same look and placement options.
`PageOriginProvider` names the page's own origin, so the server and the browser render the same links.
Without it, `Link` uses `location.origin`, and on a server every absolute web address counts as another.
`checkIsOtherOrigin(href, pageOrigin)` is that rule, and `NEW_TAB_HINT_HTML` from `./new-tab` draws the
arrow and hint for a link written as HTML.
`ButtonLink` follows the same rule, and also opens a new tab when given `target="_blank"`.
`LinkProvider` accepts `prepareHref(href): string` for click-time outgoing addresses. `Link`,
`NewTabLink` and `ButtonLink` use it for ordinary, modifier, middle-button and keyboard activation. Rendered and copied
addresses stay unchanged. Return the original address for links that need no preparation.

For a receiving site, `createThemeScript({fragmentKey})` replaces `THEME_SCRIPT` in the same head
script slot. Its final matching fragment field pins `light` or `dark` before paint and is removed with
`replaceState`. Other fragment fields, the query and history state survive. Unknown choices leave the
saved theme intact. Without `fragmentKey`, the script leaves fragments alone.

## Checkbox and radio controls

`Checkbox` and `Radio` from `@typerionlabs/ui` keep their drawn size while touch press areas reach
at least 44 px in both directions. Table pick columns leave room for that reach without overlapping
the next header. Fine-pointer layouts stay unchanged. Links inside a visible label keep their own navigation.

`MultiChoicePills` presents independent checkbox choices. Its `value` and `onChange` use arrays of
option values, including an empty array when nothing is selected.

## Slider controls

`Slider` and `RangeSlider` from `@typerionlabs/ui` accept `isDisabled`. While disabled, they need no
`onChange` callback. Their thumbs, typed values and Reset stay unavailable without changing layout.
Put `EARLY_INPUT_SCRIPT` in the page's head to preserve native input across hydration.
Hydration ownership follows each DOM control, not its id. A freshly painted reader can reuse the
previous reader's ids and still adopt its own early input.
Disabling discards pending typing and gestures, including a touch begun before hydration.
Enabling needs a fresh move and never replays an early move or a value the owner refused.

Horizontal sliders use `touch-action: pan-y` on their track and thumbs. A swipe that starts mostly
vertical anywhere on a single or paired slider scrolls the page without changing its value. A drag
that starts horizontally keeps editing through later vertical drift. A released tap also sets the
value, including a tap on the track. Keyboard and mouse input stay unchanged.
`controlGestures.touch.spec.ts` checks vertical scrolling, track taps, and the published Python
example's control and output. `controlAnchor.spec.ts` checks horizontal-first dragging through drift
while reactive output changes height.

Losing the window or changing page visibility ends a slider drag. Returning needs a fresh press.
The same loss releases a dismissed `Toggletip`'s outside-click guard, so the next activation still works.

## File fields

Pass `isDisabled` to `FileField` while an operation is pending. Choosing, dropping, pasting and Remove
stay unavailable, and the field keeps its current files.

`FileField` is the drop zone with the current files, Replace and Remove. `FileButton` contains the
same native picker and choice checks, but shows only its label, optional glyph and refusal message.
It accepts no current value, `labelId` or `presentation`. Use `isDisabled` while an operation is pending,
and `aria-describedby` to connect an existing explanation to the button.
