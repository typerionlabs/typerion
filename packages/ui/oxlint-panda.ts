import {fileURLToPath} from 'node:url';

import {createPandaPlugin} from '@pandacss/eslint-plugin';

/*
 * Config.
 */

// Oxlint binds one Panda project per plugin, so each workspace with a Panda config lints through its own.
const {rules} = await createPandaPlugin({cwd: fileURLToPath(new URL('.', import.meta.url))});

export default {meta: {name: '@pandacss'}, rules};
