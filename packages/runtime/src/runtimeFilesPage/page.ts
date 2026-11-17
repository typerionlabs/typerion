/*
 * The shared runtime files origin's page. It takes ports only from the app origins its server allows.
 */

import {startRuntimeFilesPage} from '#/runtimeFilesPage.ts';
import {readParentOrigin} from '#/sandboxConfig.ts';

/*
 * Script.
 */

startRuntimeFilesPage(window, readParentOrigin(document, window.location.href));
