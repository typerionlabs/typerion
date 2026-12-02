import {createContext, useContext} from 'react';
import type {ReactNode} from 'react';

/*
 * Constants.
 */

const DrawingDestination = createContext(true);

/*
 * Components.
 */

/** Keeps outgoing frame sizes fixed and runtime addresses on the destination. */
export function DrawingDestinationProvider({
  isActive,
  children
}: {
  readonly isActive: boolean;
  readonly children: ReactNode;
}) {
  return <DrawingDestination value={isActive}>{children}</DrawingDestination>;
}

/*
 * Hooks.
 */

export function useIsDrawingDestination(): boolean {
  return useContext(DrawingDestination);
}
