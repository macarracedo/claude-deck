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
    sessionKey: null,         // claude.ai sessionKey cookie (fallback)
    oauthToken: null,         // explicit OAuth token override
    apiKey: null,             // Anthropic API key
    orgId: null,              // Anthropic org ID
    pollInterval: 300000,     // 5 minutes, also the minimum (Anthropic rate-limits it)
    autoReadClaudeCredentials: true, // auto-read ~/.claude/.credentials.json
    antigravity: {
      enabled: true,
      binaryPath: null,       // auto-detect agy on PATH or %LOCALAPPDATA%\agy\bin\agy.exe
      pollInterval: 60000     // 1 minute
    }
  },
  localSessions: {
    enabled: true,
    pollInterval: 10000,      // 10 seconds for local scan
    customPaths: []
  },
  display: {
    temperatureUnit: 'celsius',
    language: 'en'
  }
};

export function loadConfig() {
  let fileConfig = {};

  try {
    if (!fs.existsSync(CONFIG_DIR)) {
      fs.mkdirSync(CONFIG_DIR, { recursive: true });
    }
  } catch { /* non-fatal */ }

  try {
    if (fs.existsSync(CONFIG_FILE)) {
      const raw = fs.readFileSync(CONFIG_FILE, 'utf-8');
      fileConfig = JSON.parse(raw);
    }
  } catch (e) {
    console.warn('[config] Could not read config file:', e.message);
  }

  const config = deepMerge(DEFAULTS, fileConfig);

  // Override from environment variables
  if (process.env.CLAUDE_SESSION_KEY) config.providers.sessionKey = process.env.CLAUDE_SESSION_KEY;
  if (process.env.CLAUDE_OAUTH_TOKEN) config.providers.oauthToken = process.env.CLAUDE_OAUTH_TOKEN;
  if (process.env.ANTHROPIC_API_KEY) config.providers.apiKey = process.env.ANTHROPIC_API_KEY;
  if (process.env.AGY_BIN) config.providers.antigravity.binaryPath = process.env.AGY_BIN;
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
