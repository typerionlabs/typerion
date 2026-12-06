import {useRef, useState} from 'react';
import type {ReactNode} from 'react';
import {Group, TooltipTrigger} from 'react-aria-components';

import {TooltipEscape} from '#/Tooltip.tsx';
import {useTooltipPopup} from '#/tooltipLoad.ts';
import {css} from '#styled-system/css/index.js';

/*
 * Components.
 */

/** A keyboard-only visual reminder. The control owns its accessible description. */
export function KeyboardHint({
  hint,
  children
}: {
  hint: string;
  children: ReactNode | ((hint: ReactNode) => ReactNode);
}) {
  const isInline = typeof children === 'function';
  const anchor = useRef<HTMLDivElement>(null);
  const [isDismissed, setIsDismissed] = useState(false);
  const {Popup, startLoad} = useTooltipPopup();
  return (
    <Group
      ref={anchor}
      role="presentation"
      className={container}
      onFocus={isInline ? undefined : startLoad}
      onKeyDownCapture={event => {
        if (isInline && event.key === 'Escape') {
          setIsDismissed(true);
        } else if (event.key === 'Tab') {
          setIsDismissed(false);
        }
      }}
      onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          setIsDismissed(false);
        }
      }}
    >
      {({isFocusWithin, isFocusVisible}) => (
        <>
          {isInline
            ? children(
                isFocusWithin && isFocusVisible && !isDismissed ? (
                  <span aria-hidden="true" data-keyboard-hint="">
                    {hint}
                  </span>
                ) : null
              )
            : children}
          {!isInline && (
            <TooltipTrigger
              isOpen={isFocusWithin && isFocusVisible && !isDismissed}
              onOpenChange={isOpen => {
                if (!isOpen && isFocusWithin) {
                  setIsDismissed(true);
                }
              }}
            >
              <TooltipEscape />
              {Popup !== undefined && (
                <Popup label={hint} kind="tip" triggerRef={anchor} placement="top start" />
              )}
            </TooltipTrigger>
          )}
        </>
      )}
    </Group>
  );
}

/*
 * Styles.
 */

const container = css({
  position: 'relative',
  display: 'flex',
  flexDirection: 'column',
  flex: '1',
  minWidth: 'none'
});
