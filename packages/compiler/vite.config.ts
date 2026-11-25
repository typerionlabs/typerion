import {FUNCTIONAL_TESTS} from '@typerionlabs/config/testing';
import {defineConfig} from 'vite-plus';

export default defineConfig({test: {...FUNCTIONAL_TESTS}});
