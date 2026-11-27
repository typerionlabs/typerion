import type {HotkeyChord} from '@tanstack/react-hotkeys';
import {useLayoutEffect, useRef} from 'react';
import type {ComponentProps, RefObject} from 'react';
import {ToggleButton, ToggleButtonGroup} from 'react-aria-components';

import {EarlyButton} from '#/EarlyButton.tsx';
import {Icon} from '#/Icon.tsx';
import type {Glyph} from '#/Icon.tsx';
import {computeAriaShortcuts} from '#/shortcuts.ts';
import {PILL_PLACE_VARS} from '#/theme/segmentPill.ts';
import {Tooltip} from '#/Tooltip.tsx';
import {segmentedControl} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

export type SegmentOption<Id extends string> = {
  readonly id: Id;
  readonly label: string;
  readonly icon?: Glyph;
};

/** Options shown with their words, or as icons alone, which can take a `shortcut` that changes the choice. */
export type SegmentedControlProps<Id extends string> = {
  label: string;
  selected: Id;
  onChange: (id: Id) => void;
  isDisabled?: boolean;
} & (
  | {show?: 'iconAndLabel'; options: readonly SegmentOption<Id>[]}
  | {show: 'icon'; options: readonly (SegmentOption<Id> & {readonly icon: Glyph})[]; shortcut?: HotkeyChord}
);

/*
 * Components.
 */

/**
 * A choice of one among a few options on a recessed track, the chosen one raised on a pill that slides
 * to each new choice. Arrows move focus. Space or Enter selects the focused option.
 */
export function SegmentedControl<Id extends string>(props: SegmentedControlProps<Id>) {
  const {label, selected, onChange} = props;
  const groupRef = useRef<HTMLDivElement>(null);
  usePillPlace(groupRef, selected);
  if (!props.options.some(option => option.id === selected)) {
    throw new Error(`"${selected}" is none of the options of "${label}".`);
  }
  const classes = segmentedControl({show: props.show});
  const shortcut = props.show === 'icon' ? props.shortcut : undefined;
  const ariaShortcuts = computeAriaShortcuts(shortcut);
  return (
    <ToggleButtonGroup
      ref={groupRef}
      className={classes.track}
      aria-label={label}
      isDisabled={props.isDisabled}
      // React Aria passes only the attributes it knows, which leaves out `aria-keyshortcuts`.
      render={groupProps => <div {...groupProps} aria-keyshortcuts={ariaShortcuts} />}
      orientation="horizontal"
      selectionMode="single"
      disallowEmptySelection
      selectedKeys={[selected]}
      onSelectionChange={keys => {
        const chosen = props.options.find(option => keys.has(option.id));
        if (chosen !== undefined) {
          onChange(chosen.id);
        }
      }}
    >
      <span className={classes.pill} aria-hidden="true" data-pill="" />
      {props.show === 'icon' &&
        props.options.map(option => (
          <Tooltip key={option.id} label={option.label} shortcut={shortcut}>
            <ToggleButton
              id={option.id}
              className={classes.segment}
              aria-label={option.label}
              data-segment={option.id}
              render={buttonProps => <SegmentFace {...buttonProps} />}
            >
              <Icon glyph={option.icon} />
            </ToggleButton>
          </Tooltip>
        ))}
      {props.show !== 'icon' &&
        props.options.map(option => (
          <ToggleButton
            key={option.id}
            id={option.id}
            className={classes.segment}
            data-segment={option.id}
            render={buttonProps => <SegmentFace {...buttonProps} />}
          >
            {option.icon !== undefined && <Icon glyph={option.icon} />}
            {option.label}
          </ToggleButton>
        ))}
    </ToggleButtonGroup>
  );
}

/** React Aria blocks activation while an unavailable choice keeps focus and leaves the tab order. */
function SegmentFace({disabled: isDisabled, ...props}: ComponentProps<'button'>) {
  return (
    <EarlyButton
      {...props}
      aria-describedby={undefined}
      aria-disabled={isDisabled || undefined}
      tabIndex={isDisabled ? -1 : props.tabIndex}
    />
  );
}

/*
 * Hooks.
 */

/**
 * Places the pill under the chosen option, and again when the options' widths change.
 * @sideEffect Writes the pill's place and tracks its native motion and option sizes.
 */
function usePillPlace(groupRef: RefObject<HTMLDivElement | null>, selected: string): void {
  const placedFor = useRef<string | undefined>(undefined);
  useLayoutEffect(() => {
    const group = groupRef.current;
    if (group === null) {
      throw new Error('A segmented control lost its track.');
    }
    const pill = group.querySelector<HTMLElement>('[data-pill]');
    if (pill === null) {
      throw new Error('A segmented control lost its pill.');
    }
    const place = (motion: 'slide' | 'jump'): void => {
      const target = group.querySelector<HTMLElement>(`[data-segment="${CSS.escape(selected)}"]`);
      if (target === null) {
        return;
      }
      // A dialog that opens with a zoom scales what the window reports, so divide that out.
      const trackBox = group.getBoundingClientRect();
      const box = target.getBoundingClientRect();
      const scale = group.offsetWidth === 0 ? 1 : trackBox.width / group.offsetWidth;
      pill.style.setProperty(
        PILL_PLACE_VARS.offset,
        `${(box.left - trackBox.left) / scale - group.clientLeft}px`
      );
      pill.style.setProperty(PILL_PLACE_VARS.width, `${box.width / scale}px`);
      pill.toggleAttribute('data-slide', motion === 'slide');
      group.toggleAttribute('data-placed', true);
    };
    const isChange = placedFor.current !== undefined && placedFor.current !== selected;
    place(isChange ? 'slide' : 'jump');
    placedFor.current = selected;

    const motions = pill.getAnimations();
    const syncMotion = (): void => {
      group.toggleAttribute('data-moving', motions.some(checkIsUnsettledAnimation));
    };
    for (const motion of motions) {
      motion.addEventListener('finish', syncMotion);
      motion.addEventListener('cancel', syncMotion);
    }
    syncMotion();

    const segments = [...group.querySelectorAll<HTMLElement>('[data-segment]')];
    const readWidths = (): string => segments.map(segment => segment.offsetWidth).join();
    const measured = {widths: readWidths()};
    const observer = new ResizeObserver(() => {
      // Ignores the initial report, which would cut a slide short.
      const widths = readWidths();
      if (widths === measured.widths) {
        return;
      }
      measured.widths = widths;
      place('jump');
      for (const motion of motions) {
        if (checkIsUnsettledAnimation(motion)) {
          motion.cancel();
        }
      }
      syncMotion();
    });
    for (const segment of segments) {
      observer.observe(segment);
    }
    return () => {
      observer.disconnect();
      for (const motion of motions) {
        motion.removeEventListener('finish', syncMotion);
        motion.removeEventListener('cancel', syncMotion);
      }
      group.removeAttribute('data-moving');
    };
  }, [groupRef, selected]);
}

/*
 * Helpers.
 */

function checkIsUnsettledAnimation(animation: Animation): boolean {
  return animation.playState === 'running' || animation.playState === 'paused';
}
