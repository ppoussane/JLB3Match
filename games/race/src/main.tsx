import '@fontsource/fredoka/500.css';
import '@fontsource/fredoka/600.css';
import '@fontsource/fredoka/700.css';
import './styles.css';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { startRunReporting } from './net/runs';
import { startSync } from './net/sync';

// The game draws text onto canvases, so wait for the font before starting.
async function boot() {
  try {
    await Promise.all([document.fonts.load('700 24px Fredoka'), document.fonts.load('600 24px Fredoka')]);
  } catch {
    // Fall back to the system font if loading fails.
  }
  // Accounts: keep a signed-in player's progress in step with the server, and send runs to the leaderboards.
  startSync();
  startRunReporting();
  createRoot(document.getElementById('root')!).render(<App />);
}

void boot();

// Installed on a phone, the game starts without a connection too (public/sw.js). Browsers allow this on HTTPS only.
if (import.meta.env.PROD && 'serviceWorker' in navigator && window.isSecureContext) {
  window.addEventListener('load', () => void navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => undefined));
}
