// Development: rebuilds the bundle when a source file changes (server or game code) and restarts the server.
// Reads ../.env if it exists. Needs a MySQL server (see DEPLOY.md).
import { spawn } from 'node:child_process';
import path from 'node:path';
import { watch } from 'rolldown';
import { config } from './build.mjs';

const here = import.meta.dirname;
let child = null;

function start() {
  child = spawn(process.execPath, ['--env-file-if-exists=../.env', '--enable-source-maps', 'dist/index.js'], { cwd: here, stdio: 'inherit' });
  child.on('exit', (code, signal) => {
    if (signal !== 'SIGTERM' && code !== null && code !== 0) console.log(`[dev] server exited with code ${code}; waiting for changes`);
  });
}

function restart() {
  if (!child || child.exitCode !== null || child.signalCode !== null) return start();
  child.once('exit', start);
  child.kill('SIGTERM');
}

const watcher = watch({ ...config, watch: { include: [path.join(here, 'src/**'), path.resolve(here, '../games/match3/src/**'), path.resolve(here, '../games/race/src/**')] } });
watcher.on('event', (e) => {
  if (e.code === 'BUNDLE_END') {
    console.log(`[dev] built in ${e.duration} ms`);
    e.result.close();
    restart();
  } else if (e.code === 'ERROR') {
    console.error('[dev] build failed:', e.error?.message ?? e.error);
    e.result?.close();
  }
});

const stop = async () => {
  await watcher.close();
  if (child && child.exitCode === null) child.kill('SIGTERM');
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
