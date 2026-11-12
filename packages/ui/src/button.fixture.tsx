import {useRef, useState} from 'react';

import {Button} from '#/Button.tsx';
import type {ButtonProps} from '#/Button.tsx';
import {Popover} from '#/Popover.tsx';

/*
 * Components.
 */

/** A button that opens a popover named Actions, and says whether it is open. */
export function ExpandedButton({variant}: Pick<ButtonProps, 'variant'>) {
  const [isOpen, setIsOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  return (
    <>
      <Button
        ref={triggerRef}
        variant={variant}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        onPress={() => setIsOpen(true)}
      >
        Actions
      </Button>
      <Popover label="Actions" isOpen={isOpen} onOpenChange={setIsOpen} triggerRef={triggerRef}>
        <Button onPress={() => setIsOpen(false)}>Done</Button>
      </Popover>
    </>
  );
}
