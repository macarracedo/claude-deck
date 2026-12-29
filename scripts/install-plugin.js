#!/usr/bin/env node
/**
 * Install the Claude Deck plugin into Ulanzi Studio's plugins directory.
 * Usage: node scripts/install-plugin.js
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '..');
const pluginSrc = path.join(projectRoot, 'plugin');

// Ulanzi Studio plugin directory
const PLUGIN_UUID = 'com.claudedeck.ulanzistudio.claudedeck';
const pluginDirName = `${PLUGIN_UUID}.ulanziPlugin`;

function getPluginsDir() {
  const platform = os.platform();
  if (platform === 'win32') {
    return path.join(os.homedir(), 'AppData', 'Roaming', 'Ulanzi', 'UlanziDeck', 'Plugins');
  } else if (platform === 'darwin') {
    return path.join(os.homedir(), 'Library', 'Application Support', 'Ulanzi', 'UlanziDeck', 'Plugins');
  } else {
    console.error('❌ Unsupported platform:', platform);
    process.exit(1);
  }
}

function copyDirSync(src, dest) {
  if (!fs.existsSync(dest)) fs.mkdirSync(dest, { recursive: true });

  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);

    if (entry.isDirectory()) {
      copyDirSync(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

// Main
const pluginsDir = getPluginsDir();
const destDir = path.join(pluginsDir, pluginDirName);

console.log('🎛️  Claude Deck Plugin Installer');
console.log(`   Source: ${pluginSrc}`);
console.log(`   Dest:   ${destDir}`);
console.log('');

if (!fs.existsSync(pluginsDir)) {
  console.error(`❌ Ulanzi Studio plugins directory not found: ${pluginsDir}`);
  console.error('   Make sure Ulanzi Studio is installed.');
  process.exit(1);
}

try {
  // Remove old installation
  if (fs.existsSync(destDir)) {
    fs.rmSync(destDir, { recursive: true, force: true });
    console.log('   🗑️  Removed previous installation');
  }

  copyDirSync(pluginSrc, destDir);
  console.log('   ✅ Plugin installed successfully!');
  console.log('');
  console.log('   Restart Ulanzi Studio to load the plugin.');
} catch (e) {
  console.error(`❌ Installation failed: ${e.message}`);
  process.exit(1);
}
