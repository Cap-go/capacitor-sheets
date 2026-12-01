import './style.css';
import { Capacitor } from '@capacitor/core';
// @capgo/capacitor-updater has no Capacitor 9 release yet. No-op stand-in for the demo app until it does.
const CapacitorUpdater = {
  notifyAppReady: async () => undefined,
};
import { initCapSheets } from '@capgo/capacitor-sheets';
import '@capgo/capacitor-sheets';

initCapSheets();
const output = document.getElementById('output');
output.textContent = 'Cap Sheets initialized. Use the trigger to open the sheet.';

if (Capacitor.isNativePlatform()) {
  CapacitorUpdater.notifyAppReady().catch((error) => console.error('Capgo notifyAppReady failed', error));
}
