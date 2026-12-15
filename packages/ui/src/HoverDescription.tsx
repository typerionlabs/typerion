import {useEffect, useId, useRef, useState} from 'react';
import type {ReactNode} from 'react';

import {TooltipEscape} from '#/Tooltip.tsx';
import {TOOLTIP_DELAY_MS, useTooltipPopup} from '#/tooltipLoad.ts';
import {TooltipTrigger} from '#/TooltipTrigger.tsx';
import {tooltip} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

export type HoverDescriptionProps = {
  /** What the text is, such as a folder's full path, read as its description too. */
  description: string;
  /** The text to describe. It sets the `id` it is given as its `aria-describedby`. */
  children: (describedBy: string) => ReactNode;
};

/*
 * Components.
 */

/**
 * Shows `description` beside text that takes no focus, on a resting mouse or pen, never a touch, and
 * never as a new tab stop. A screen reader hears it with the text, which `children` points at it.
 */
export function HoverDescription({description, children}: HoverDescriptionProps) {
  const descriptionId = useId();
  const {Popup, startLoad} = useTooltipPopup();
  const anchor = useRef<HTMLSpanElement>(null);
  // The anchor has no box of its own, so the tooltip sits by the text it holds.
  const text = useRef<Element | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [isOpen, setIsOpen] = useState(false);
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <span
      ref={anchor}
      className={tooltip().anchor}
      onPointerEnter={event => {
        if (event.pointerType === 'touch') {
          return;
        }
        startLoad();
        text.current = anchor.current?.firstElementChild ?? null;
        timer.current = setTimeout(() => setIsOpen(true), TOOLTIP_DELAY_MS);
      }}
      onPointerLeave={() => {
        clearTimeout(timer.current);
        setIsOpen(false);
      }}
    >
      {children(descriptionId)}
      <span id={descriptionId} hidden>
        {description}
      </span>
      <TooltipTrigger isOpen={isOpen} onOpenChange={setIsOpen}>
        <TooltipEscape />
        {Popup !== undefined && (
          <Popup label={description} kind="name" triggerRef={text} placement="bottom start" />
        )}
      </TooltipTrigger>
    </span>
  );
}
