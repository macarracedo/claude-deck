/**
 * Configuration management for Claude Deck
 *
 * Reads from:
 * 1. ~/.claude-deck/config.json (user config)
 * 2. Environment variables
 * 3. Command-line arguments
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const CONFIG_DIR = path.join(os.homedir(), '.claude-deck');
const CONFIG_FILE = path.join(CONFIG_DIR, 'config.json');

const DEFAULTS = {
  bridge: {
    port: 17824,
    host: '127.0.0.1'
  },
  providers: {
    sessionKey: null,       // claude.ai sessionKey cookie
    oauthToken: null,       // OAuth token from Claude CLI
    apiKey: null,           // Anthropic API key
    orgId: null,            // Anthropic org ID
    pollInterval: 60000     // 1 minute for API polling
  },
  localSessions: {
    enabled: true,
    pollInterval: 5000,     // 5 seconds for local scan
    customPaths: []
  },
  display: {
    temperatureUnit: 'celsius',
    language: 'en'
  }
};

export function loadConfig() {
  let fileConfig = {};

  // Ensure config directory exists
  try {
    if (!fs.existsSync(CONFIG_DIR)) {
      fs.mkdirSync(CONFIG_DIR, { recursive: true });
    }
  } catch { /* non-fatal */ }

  // Read config file
  try {
    if (fs.existsSync(CONFIG_FILE)) {
      const raw = fs.readFileSync(CONFIG_FILE, 'utf-8');
      fileConfig = JSON.parse(raw);
    }
  } catch (e) {
    console.warn('[config] Could not read config file:', e.message);
  }

  // Merge with defaults
  const config = deepMerge(DEFAULTS, fileConfig);

  // Override from environment variables
  if (process.env.CLAUDE_SESSION_KEY) config.providers.sessionKey = process.env.CLAUDE_SESSION_KEY;
  if (process.env.CLAUDE_OAUTH_TOKEN) config.providers.oauthToken = process.env.CLAUDE_OAUTH_TOKEN;
  if (process.env.ANTHROPIC_API_KEY) config.providers.apiKey = process.env.ANTHROPIC_API_KEY;
  if (process.env.CLAUDE_DECK_PORT) config.bridge.port = parseInt(process.env.CLAUDE_DECK_PORT, 10);

  // Parse CLI arguments
  for (const arg of process.argv.slice(2)) {
    if (arg.startsWith('--port=')) config.bridge.port = parseInt(arg.split('=')[1], 10);
    if (arg.startsWith('--session-key=')) config.providers.sessionKey = arg.split('=')[1];
    if (arg.startsWith('--api-key=')) config.providers.apiKey = arg.split('=')[1];
  }

  return config;
}

export function saveConfig(config) {
  try {
    if (!fs.existsSync(CONFIG_DIR)) {
      fs.mkdirSync(CONFIG_DIR, { recursive: true });
    }
    fs.writeFileSync(CONFIG_FILE, JSON.stringify(config, null, 2), 'utf-8');
    return true;
  } catch (e) {
    console.error('[config] Could not save config:', e.message);
    return false;
  }
}

export function getConfigPath() {
  return CONFIG_FILE;
}

function deepMerge(target, source) {
  const result = { ...target };
  for (const key of Object.keys(source)) {
    if (source[key] && typeof source[key] === 'object' && !Array.isArray(source[key])) {
      result[key] = deepMerge(target[key] || {}, source[key]);
    } else {
      result[key] = source[key];
    }
  }
  return result;
}
