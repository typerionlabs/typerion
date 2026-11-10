import {createContext} from 'react';

import type {ShellChrome} from '#/types/chrome.ts';

export const ShellContext = createContext<ShellChrome | undefined>(undefined);
