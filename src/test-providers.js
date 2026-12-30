#!/usr/bin/env node
/**
 * Test script for Claude Deck multi-provider suite
 * Run: npm test
 */

import { loadConfig } from './config.js';
import { AnthropicApiProvider, AntigravityProvider, LocalSessionsProvider } from './providers/index.js';

const config = loadConfig();

console.log('🧪 Claude Deck Multi-Provider Test\n');

// Test 1: Local sessions
console.log('─── Local Sessions (Claude) ───');
const local = new LocalSessionsProvider({ paths: config.localSessions.customPaths });
const scanResult = local.scan();
console.log(`Sessions found: ${scanResult.totalSessions} (${scanResult.activeSessions} active)`);
console.log(`Sources: ${scanResult.sources.join(', ') || 'none'}`);
console.log(`Tokens: ${scanResult.tokens.total.toLocaleString()} total (${scanResult.tokens.totalIn} in / ${scanResult.tokens.totalOut} out / ${scanResult.tokens.cacheRead} cache read / ${scanResult.tokens.cacheWrite} cache write)`);

// Test 2: Claude API provider
console.log('\n─── Claude Usage Provider ───');
const claude = new AnthropicApiProvider({
  sessionKey: config.providers.sessionKey,
  oauthToken: config.providers.oauthToken,
  apiKey: config.providers.apiKey,
  orgId: config.providers.orgId,
  autoReadClaudeCredentials: config.providers.autoReadClaudeCredentials
});
console.log('Credentials:', claude.getCredentialStatus());
const claudeRes = await claude.fetch();
console.log(`Status: ${claudeRes.status} | Source: ${claudeRes.source} | Plan: ${claudeRes.plan}`);
if (claudeRes.status === 'connected') {
  console.log(`5h Session: ${claudeRes.session.percentUsed.toFixed(1)}% used (resets ${claudeRes.session.resetsAt})`);
  console.log(`7d Weekly:  ${claudeRes.weekly.percentUsed.toFixed(1)}% used (resets ${claudeRes.weekly.resetsAt})`);
  if (claudeRes.extraUsage?.enabled) {
    console.log(`Extra:      ${claudeRes.extraUsage.used.toFixed(2)} / ${claudeRes.extraUsage.limit.toFixed(2)} ${claudeRes.extraUsage.currency} (${claudeRes.extraUsage.percentUsed.toFixed(1)}%)`);
  }
} else {
  console.log('Error:', claudeRes.error?.error || 'unknown');
}

// Test 3: Antigravity CLI provider
console.log('\n─── Antigravity CLI Provider ───');
const agy = new AntigravityProvider(config.providers.antigravity);
console.log('Binary:', agy.getBinary());
const agyRes = await agy.fetch();
console.log(`Status: ${agyRes.status} | Source: ${agyRes.source} | Group: ${agyRes.plan}`);
if (agyRes.status === 'connected') {
  for (const l of agyRes.limits) {
    console.log(`${l.label}: ${l.percent.toFixed(1)}% used / ${l.percentRemaining.toFixed(1)}% left (resets ${l.resetsAt})`);
  }
  console.log(`Conversations: ${agyRes.sessions.active} active / ${agyRes.sessions.total} total`);
} else {
  console.log('Error:', agyRes.error?.error || 'unknown');
}

console.log('\n✅ Test complete');
