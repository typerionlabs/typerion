/*
 * React Aria's tooltip trigger, apart from its tooltip. React Aria keeps both in one module, and its
 * tooltip brings the overlay's positioning with it, so a trigger drawn from there would put that code
 * in every page's first load, though the tooltip itself loads only once a pointer or focus asks for it.
 */

import {createContext, useRef} from 'react';
import type {ReactNode, RefObject} from 'react';
import {FocusableProvider} from 'react-aria/private/interactions/useFocusable';
import {useTooltipTrigger} from 'react-aria/useTooltipTrigger';
import {useTooltipTriggerState} from 'react-stately/useTooltipTriggerState';
import type {TooltipTriggerProps, TooltipTriggerState} from 'react-stately/useTooltipTriggerState';

/*
 * Constants.
 */

/** What the trigger tells its tooltip: whether it shows, its props, and the control it names. */
export const TooltipTriggerContext = createContext<
  | {
      readonly state: TooltipTriggerState;
      readonly tooltipProps: ReturnType<typeof useTooltipTrigger>['tooltipProps'];
      readonly triggerRef: RefObject<Element | null>;
    }
  | undefined
>(undefined);

/*
 * Components.
 */

/** Opens and closes the tooltip among `children` as React Aria's `TooltipTrigger` does. */
export function TooltipTrigger(props: TooltipTriggerProps & {children: ReactNode}) {
  const state = useTooltipTriggerState(props);
  const triggerRef = useRef<HTMLElement>(null);
  const {triggerProps, tooltipProps} = useTooltipTrigger(props, state, triggerRef);
  return (
    <TooltipTriggerContext value={{state, tooltipProps, triggerRef}}>
      <FocusableProvider {...triggerProps} ref={triggerRef}>
        {props.children}
      </FocusableProvider>
    </TooltipTriggerContext>
  );
}
