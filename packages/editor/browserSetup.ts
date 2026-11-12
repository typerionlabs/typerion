import '#/index.css';
import {THEME_SCRIPT} from '@typerionlabs/ui';
import {readyProductFaces} from '@typerionlabs/ui/testing/faces';

// Each browser test document gets the real head script once, before any page renders.
const script = document.createElement('script');
script.textContent = THEME_SCRIPT;
document.head.append(script);

// And the design system's faces in use before its first test lays out text.
await readyProductFaces();
