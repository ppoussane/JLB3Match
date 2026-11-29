// Bundles src/index.ts (and the game code it imports through @game/* and @race/*) into dist/index.js.
// npm packages and Node built-ins stay external: they are installed next to the bundle.
import path from 'node:path';
import { build } from 'rolldown';

const here = import.meta.dirname;

/** @type {import('rolldown').BuildOptions} */
export const config = {
  input: path.join(here, 'src/index.ts'),
  platform: 'node',
  cwd: here,
  resolve: { alias: { '@game': path.resolve(here, '../games/match3/src'), '@race': path.resolve(here, '../games/race/src') } },
  external: (id) => !(id.startsWith('.') || id.startsWith('/') || id.startsWith('\0') || id.startsWith('@game/') || id.startsWith('@race/') || path.isAbsolute(id)),
  output: { file: path.join(here, 'dist/index.js'), format: 'esm', sourcemap: true },
  logLevel: 'warn',
};

if (import.meta.url === `file://${process.argv[1]}`) {
  const start = Date.now();
  await build(config);
  console.log(`server/dist/index.js built in ${Date.now() - start} ms`);
}
