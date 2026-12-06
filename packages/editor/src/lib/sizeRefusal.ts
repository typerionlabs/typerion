import {createContext} from 'react';

/** How the host refuses the open draft's text for its size, or `undefined` while the text fits. */
export const SizeRefusalContext = createContext<string | undefined>(undefined);
