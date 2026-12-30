/**
 * Quick test: does your sessionKey work against claude.ai?
 *
 * Usage: node scripts/test-sessionkey.js
 *
 * Reads sessionKey from ~/.claude-deck/config.json
 */

import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const configPath = path.join(os.homedir(), '.claude-deck', 'config.json');

let sessionKey;
try {
  const raw = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
  sessionKey = raw.providers?.sessionKey;
} catch (e) {
  console.error(`❌ Could not read ${configPath}: ${e.message}`);
  process.exit(1);
}

if (!sessionKey) {
  console.error('❌ No sessionKey found in config.json');
  process.exit(1);
}

console.log(`✓ sessionKey found (${sessionKey.length} chars, starts with "${sessionKey.substring(0, 8)}...")`);
console.log('\n--- Step 1: GET /api/organizations ---');

function httpsGet(urlPath) {
  return new Promise((resolve) => {
    const options = {
      hostname: 'claude.ai',
      path: urlPath,
      method: 'GET',
      headers: {
        'Cookie': `sessionKey=${sessionKey}`,
        'Accept': 'application/json',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
      }
    };

    const req = https.request(options, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        console.log(`HTTP ${res.statusCode}`);
        resolve({ status: res.statusCode, body: data });
      });
    });
    req.on('error', (e) => {
      console.error(`Network error: ${e.message}`);
      resolve({ status: 0, error: e.message });
    });
    req.setTimeout(15000, () => {
      req.destroy();
      console.error('Timeout after 15s');
      resolve({ status: 0, error: 'timeout' });
    });
    req.end();
  });
}

async function main() {
  // Step 1: Get organizations
  const orgsRes = await httpsGet('/api/organizations');

  if (orgsRes.status !== 200) {
    console.error(`❌ Failed to fetch organizations (HTTP ${orgsRes.status})`);
    if (orgsRes.status === 401 || orgsRes.status === 403) {
      console.error('   → sessionKey is INVALID or EXPIRED. Get a fresh one from claude.ai cookies.');
    }
    console.log('\nRaw response:', orgsRes.body?.substring(0, 500));
    return;
  }

  let orgs;
  try {
    orgs = JSON.parse(orgsRes.body);
  } catch (e) {
    console.error('❌ Could not parse response:', e.message);
    console.log('Raw:', orgsRes.body?.substring(0, 500));
    return;
  }

  if (!Array.isArray(orgs) || orgs.length === 0) {
    console.error('❌ No organizations returned');
    console.log('Response:', JSON.stringify(orgs, null, 2).substring(0, 500));
    return;
  }

  const org = orgs[0];
  console.log(`✓ Organization: "${org.name}" (${org.uuid})`);
  console.log(`  Plan: ${org.billing_type || org.plan || 'unknown'}`);

  // Step 2: Get usage
  console.log(`\n--- Step 2: GET /api/organizations/${org.uuid}/usage ---`);
  const usageRes = await httpsGet(`/api/organizations/${org.uuid}/usage`);

  if (usageRes.status !== 200) {
    console.error(`❌ Failed to fetch usage (HTTP ${usageRes.status})`);
    console.log('Raw response:', usageRes.body?.substring(0, 500));
    return;
  }

  let usage;
  try {
    usage = JSON.parse(usageRes.body);
  } catch (e) {
    console.error('❌ Could not parse usage:', e.message);
    console.log('Raw:', usageRes.body?.substring(0, 500));
    return;
  }

  console.log('✓ Usage data received!');
  console.log('Keys:', Object.keys(usage).join(', '));
  console.log('\nFull response:');
  console.log(JSON.stringify(usage, null, 2).substring(0, 2000));
}

main();
