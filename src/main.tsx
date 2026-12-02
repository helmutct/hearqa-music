import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { ErrorBoundary } from './ui/ErrorBoundary';
import './global.css';
import { getLocale } from './lib/i18n';
import { installPlayerLifecycle } from './player/musicPlayerSingleton';
import { installInputModeTracking } from './lib/nav/inputMode';
import { installSpatialNavigation } from './lib/nav/spatial';
import { registerServiceWorker } from './webShell/registerServiceWorker';

// Reflect the resolved locale on <html> so the browser hyphenates, picks
// fonts, and announces content correctly. The old app hardcoded lang="pt-BR"
// for every user.
document.documentElement.lang = getLocale();

// Wire the player's process-level listeners (session restore, persistence on
// pagehide, native lock-screen commands) BEFORE React mounts, so a restored
// session is already in the store on first paint.
installPlayerLifecycle();

installInputModeTracking();
// AFTER the modality is known: the engine starts only on a remote, and
// re-checks on every modality change so a late-reporting TV still gets it.
installSpatialNavigation();
registerServiceWorker();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {/* ⚠️ O BOUNDARY POR FORA DO `<App />`, e não dentro: um erro no próprio
        `App` (o router, os atalhos, o ciclo de vida do player) é exactamente
        o que dá ecrã branco, e um boundary lá dentro não o apanharia. */}
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
