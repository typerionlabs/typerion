import type {ComponentProps} from 'react';
import {RouterProvider} from 'react-aria-components';

/*
 * Types.
 */

export type LinkProviderProps = ComponentProps<typeof RouterProvider>;

/*
 * Components.
 */

/** The one place an app wires its router, so every `Link` and `ButtonLink` inside navigates client-side. */
export function LinkProvider(props: LinkProviderProps) {
  return <RouterProvider {...props} />;
}
