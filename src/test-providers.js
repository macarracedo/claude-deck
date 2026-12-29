#!/usr/bin/env node
/**
 * Test script for Claude Deck providers
 * Run: node src/test-providers.js
 */

import { loadConfig } from './config.js';
import { AnthropicApiProvider } from './providers/anthropic-api.js';
import { LocalSessionsProvider } from './providers/local-sessions.js';

const config = loadConfig();

console.log('🧪 Claude Deck Provider Test\n');

// Test 1: Local sessions
console.log('─── Local Sessions Provider ───');
const local = new LocalSessionsProvider({
  paths: config.localSessions.customPaths
});

const searchPaths = local.getSearchPaths();
console.log(`Search paths found: ${searchPaths.length}`);
for (const p of searchPaths) console.log(`  📁 ${p}`);

const scanResult = local.scan();
console.log(`\nSessions found: ${scanResult.totalSessions}`);
console.log(`Active (last 5 min): ${scanResult.activeSessions}`);
console.log(`Sources: ${scanResult.sources.join(', ') || 'none'}`);
if (scanResult.tokens.total > 0) {
  console.log(`Tokens: ${scanResult.tokens.totalIn} in / ${scanResult.tokens.totalOut} out`);
}
for (const s of scanResult.sessions.slice(0, 5)) {
  console.log(`  - [${s.source}] ${s.id.substring(0, 20)}... (${s.project || s.conversations + ' convos'})`);
}

// Test 2: API provider
console.log('\n─── Anthropic API Provider ───');
const hasCredentials = config.providers.sessionKey || config.providers.oauthToken || config.providers.apiKey;

if (hasCredentials) {
  const api = new AnthropicApiProvider({
    sessionKey: config.providers.sessionKey,
    oauthToken: config.providers.oauthToken,
    apiKey: config.providers.apiKey,
  });

  console.log('Credentials configured ✅');
  console.log('Attempting API fetch...');

  try {
    const result = await api.fetch();
    console.log(`\nPlan: ${result.plan}`);
    console.log(`Source: ${result.source}`);
    console.log(`Messages used: ${result.usage.messagesUsed}/${result.usage.messagesLimit}`);
    console.log(`Remaining: ${result.usage.messagesRemaining}`);
    console.log(`Usage: ${result.usage.percentUsed.toFixed(1)}%`);
    console.log(`Resets at: ${result.usage.resetAt || 'unknown'}`);
  } catch (e) {
    console.log(`❌ API fetch failed: ${e.message}`);
  }
} else {
  console.log('No credentials configured ⚠️');
  console.log(`Edit ${config.configPath || '~/.claude-deck/config.json'} to add:`);
  console.log('  - providers.sessionKey  (from claude.ai cookie)');
  console.log('  - providers.oauthToken  (from Claude CLI oauth)');
  console.log('  - providers.apiKey      (from console.anthropic.com)');
}

console.log('\n✅ Test complete');
