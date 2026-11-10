import {THEME_SCRIPT} from '@typerionlabs/ui';

// Each browser test document gets the real head script once, before any page renders.
const script = document.createElement('script');
script.textContent = THEME_SCRIPT;
document.head.append(script);
