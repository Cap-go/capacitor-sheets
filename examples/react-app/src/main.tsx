import { Capacitor } from '@capacitor/core';
import { createRoot } from 'react-dom/client';

import '@capgo/capacitor-sheets';
import './styles.css';
import { UsecaseGallery } from './UsecaseGallery';

function App() {
  return <UsecaseGallery />;
}

const root = document.getElementById('root');
if (!root) throw new Error('Root element not found');

async function notifyCapgoReady() {
  if (!Capacitor.isNativePlatform()) return;

  // @capgo/capacitor-updater has no Capacitor 9 release yet. Stand-in for the demo app until it does.
  // The updater hid the splash screen (autoSplashscreen) on notifyAppReady, so the stand-in hides it.
  const { SplashScreen } = await import('@capacitor/splash-screen');
  const CapacitorUpdater = { notifyAppReady: (): Promise<void> => SplashScreen.hide() };
  await CapacitorUpdater.notifyAppReady();
}

void notifyCapgoReady().catch(() => undefined);

createRoot(root).render(<App />);
