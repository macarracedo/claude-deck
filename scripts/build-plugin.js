#!/usr/bin/env node
/**
 * Assemble the self-contained plugin folder: plugin/ + the bridge (src/) + `ws`.
 * Nothing else is needed at runtime, because Ulanzi Studio ships its own Node.js.
 * Usage: node scripts/build-plugin.js   -> dist/<uuid>.ulanziPlugin
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const PLUGIN_DIR_NAME = 'com.claudedeck.ulanzistudio.claudedeck.ulanziPlugin';

export function buildPlugin(dest) {
  const ws = path.join(root, 'node_modules', 'ws');
  if (!fs.existsSync(ws)) throw new Error('Missing dependency "ws". Run `npm install` first.');
  fs.rmSync(dest, { recursive: true, force: true });
  fs.cpSync(path.join(root, 'plugin'), dest, { recursive: true });
  fs.cpSync(path.join(root, 'src'), path.join(dest, 'bridge'), {
    recursive: true,
    filter: (src) => path.basename(src) !== 'test-providers.js'
  });
  fs.cpSync(ws, path.join(dest, 'node_modules', 'ws'), { recursive: true });
  fs.copyFileSync(path.join(root, 'LICENSE'), path.join(dest, 'LICENSE'));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dest = path.join(root, 'dist', PLUGIN_DIR_NAME);
  buildPlugin(dest);
  console.log(`Built ${dest}`);
}
