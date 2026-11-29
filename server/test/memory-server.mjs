// Bundles test/memory-server.ts the way build.mjs bundles the server, then runs it (see that file).
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'rolldown';
import { config } from '../build.mjs';

const here = import.meta.dirname;
const file = path.join(here, '..', 'dist', 'memory-server.js');
await build({ ...config, input: path.join(here, 'memory-server.ts'), output: { ...config.output, file } });
await import(pathToFileURL(file).href);
