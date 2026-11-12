import '#/index.css';
import {readyProductFaces} from '#/productFaces.fixture.ts';

// Every test file's page has the design system's faces in use before its first test lays out text.
await readyProductFaces();
