#!/usr/bin/env node
/**
 * Build the plugin from this checkout and install it into Ulanzi Studio.
 * Usage: npm run install-plugin
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildPlugin, PLUGIN_DIR_NAME } from './build-plugin.js';

const base = {
  win32: ['AppData', 'Roaming'],
  darwin: ['Library', 'Application Support']
}[os.platform()];

try {
  if (!base) throw new Error(`Ulanzi Studio does not run on ${os.platform()}`);
  const pluginsDir = path.join(os.homedir(), ...base, 'Ulanzi', 'UlanziDeck', 'Plugins');
  if (!fs.existsSync(pluginsDir)) throw new Error(`Ulanzi Studio plugins folder not found: ${pluginsDir}`);

  const dest = path.join(pluginsDir, PLUGIN_DIR_NAME);
  buildPlugin(dest);
  console.log(`✅ Installed to ${dest}`);
  console.log('   Restart Ulanzi Studio (quit it from the tray icon) to load it.');
} catch (e) {
  console.error(`❌ ${e.message}`);
  process.exit(1);
}
