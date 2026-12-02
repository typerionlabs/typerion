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
export function KeyboardHint({hint, children}: {hint: string; children: ReactNode}) {
  const anchor = useRef<HTMLDivElement>(null);
  const [isDismissed, setIsDismissed] = useState(false);
  const {Popup, startLoad} = useTooltipPopup();
  return (
    <Group
      ref={anchor}
      role="presentation"
      className={container}
      onFocus={startLoad}
      onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          setIsDismissed(false);
        }
      }}
    >
      {({isFocusWithin, isFocusVisible}) => (
        <>
          {children}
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
        </>
      )}
    </Group>
  );
}

/*
 * Styles.
 */

const container = css({display: 'flex', flexDirection: 'column', flex: '1', minWidth: 'none'});
