/**
 * Offline plugin tests: settings, renderers, and the real plugin process running
 * against a mock Ulanzi Studio (WebSocket) and a mock bridge (HTTP).
 * Run: npm run test:plugin
 */
import { test, after, before } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import '../plugin/plugin/settings.js';
import { buildPlugin } from '../scripts/build-plugin.js';
import { AnthropicApiProvider } from '../src/providers/anthropic-api.js';
import { LocalSessionsProvider } from '../src/providers/local-sessions.js';
import { renderQuota } from '../plugin/plugin/render.js';

const { APP_ID, normalize, pressAction } = globalThis.ClaudeDeckSettings;

const provider = (id, session, weekly, extra = {}) => ({
  id, name: id === 'claude' ? 'Claude' : 'Antigravity CLI', status: 'connected',
  session: session === null ? null : { percentUsed: session, resetsAt: null },
  weekly: { percentUsed: weekly, resetsAt: null },
  mostUrgent: { percent: Math.max(session ?? 0, weekly) },
  extraUsage: { enabled: false }, sessions: { active: 1, total: 2 }, ...extra
});
const DATA = {
  summary: { activeSessions: 2, connectedCount: 2, totalCount: 2 },
  providers: [provider('claude', 16, 30), provider('antigravity', null, 96)]
};

// ─── Settings ────────────────────────────────────────────────────
test('settings from older inspectors keep their meaning', () => {
  assert.equal(normalize('x.sessioninfo', { displayMode: 'wide' }).viz, 'wide');
  assert.equal(normalize('x.tokencounter', { displayMode: 'weekly' }).window, 'weekly');
  assert.equal(normalize('x.tokencounter', { displayMode: 'dual' }).window, 'auto');
  assert.equal(normalize('x.tokencounter', {}).provider, 'cycle');
  assert.equal(normalize('x.sessioninfo', {}).provider, 'all');
});

test('new settings win over legacy ones and invalid values fall back', () => {
  assert.equal(normalize('x.sessioninfo', { displayMode: 'wide', viz: 'ring' }).viz, 'ring');
  assert.equal(normalize('x.providerquota', { viz: 'nope', metric: 'nope' }).viz, 'bar');
  assert.deepEqual(normalize('x.providerquota', { cycleItems: [] }).cycleItems, ['all', 'claude', 'antigravity']);
  assert.deepEqual(normalize('x.providerquota', { cycleItems: 'claude' }).cycleItems, ['claude']);
});

test('press action follows whether the button cycles', () => {
  assert.equal(pressAction({ provider: 'cycle', press: 'auto' }), 'cycle');
  assert.equal(pressAction({ provider: 'claude', press: 'auto' }), 'refresh');
  assert.equal(pressAction({ provider: 'claude', press: 'cycle' }), 'refresh');
  assert.equal(pressAction({ provider: 'cycle', press: 'dashboard' }), 'dashboard');
});

// ─── Rendering ───────────────────────────────────────────────────
test('every style renders every target without invalid numbers', () => {
  const partial = { providers: [{ id: 'claude', name: 'Claude', status: 'error', session: { percentUsed: 0 } }] };
  for (const data of [DATA, partial, null]) {
    for (const target of ['all', 'claude', 'antigravity', 'urgent']) {
      for (const viz of ['bar', 'ring', 'rings', 'numeric', 'wide']) {
        const svg = renderQuota(data, target, { viz });
        assert.doesNotMatch(svg, /NaN|undefined|null/, `${target}/${viz}`);
        assert.match(svg, viz === 'wide' ? /width="458" height="196"/ : /width="144" height="144"/);
      }
    }
  }
});

test('used and left are consistent for both providers', () => {
  assert.match(renderQuota(DATA, 'claude'), />16%</);
  assert.match(renderQuota(DATA, 'antigravity'), />96%</);
  assert.match(renderQuota(DATA, 'claude', { metric: 'left' }), />84%</);
  assert.match(renderQuota(DATA, 'antigravity', { metric: 'left' }), />4%</);
});

test('a disconnected provider shows a dash, not 0%', () => {
  const svg = renderQuota({ providers: [{ ...DATA.providers[0], status: 'error' }] }, 'claude');
  assert.match(svg, />—</);
  assert.doesNotMatch(svg, />0%</);
});

test('urgent picks the provider and window closest to the limit', () => {
  assert.match(renderQuota(DATA, 'urgent'), />AGY</);
  const svg = renderQuota({ providers: [provider('claude', 10, 80)] }, 'urgent');
  assert.match(svg, /7d USED/);
});

// ─── Claude polling ──────────────────────────────────────────────
test('Claude polling backs off, reuses fresh readings and survives a restart', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-deck-cache-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const cachePath = path.join(dir, 'usage.json');
  const good = { status: 'connected', timestamp: new Date().toISOString(), organization: 'me@example.com', session: { percentUsed: 5 } };

  const p = new AnthropicApiProvider({ pollInterval: 60000, cachePath });
  let calls = 0;
  let result = { status: 'error' };
  p._fetchNow = async () => { calls++; if (result.status === 'connected') p._lastData = result; return result; };

  const delays = [];
  for (let i = 0; i < 5; i++) { await p.fetch(); delays.push(p._nextDelay() / 60000); }
  assert.deepEqual(delays, [1, 2, 4, 5, 5]);

  result = good;
  await p.fetch();
  assert.equal(p._nextDelay(), 5 * 60000);
  await p.fetch();
  assert.equal(calls, 6, 'a fresh reading is reused');
  await p.fetch({ force: true });
  assert.equal(calls, 7);

  assert.doesNotMatch(fs.readFileSync(cachePath, 'utf-8'), /example\.com/);
  const restarted = new AnthropicApiProvider({ cachePath });
  restarted._loadCache();
  assert.equal(restarted.getLastData().session.percentUsed, 5);
});

// ─── Plugin process ──────────────────────────────────────────────
let studio, bridge, plugin, socket;
const mockHome = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-deck-home-'));
let refreshStale = false, stale = false, dropNextGet = false;
let reusedConnections = 0;
const messages = [];

const icons = (key) => messages
  .filter((m) => m.cmd === 'state' && m.param?.statelist?.[0].key === key)
  .map((m) => Buffer.from(m.param.statelist[0].data.split(',')[1], 'base64').toString());

async function until(check, what) {
  for (let i = 0; i < 100; i++) {
    const value = check();
    if (value) return value;
    await new Promise((r) => setTimeout(r, 30));
  }
  assert.fail(`timed out waiting for ${what}`);
}

const event = (cmd, action, key, extra = {}) =>
  socket.send(JSON.stringify({ cmd, uuid: `${APP_ID}.${action}`, key, actionid: `id-${key}`, ...extra }));
const iconMatching = (key, re) => until(() => re.test(icons(key).at(-1) || ''), `${key} to show ${re}`);
const saved = (key) => messages.filter((m) => m.cmd === 'paramfromplugin' && m.key === key).at(-1)?.param;

before(async () => {
  bridge = http.createServer((req, res) => {
    if (req.method === 'GET' && dropNextGet) {
      dropNextGet = false;
      req.socket.destroy();
      return;
    }
    if (req.headers.connection !== 'close') reusedConnections++;
    if (req.method === 'POST') stale = refreshStale;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(req.method === 'POST' ? { success: true }
      : { ...DATA, providers: DATA.providers.map((p) => ({ ...p, stale })) }));
  }).listen(0, '127.0.0.1');
  studio = new WebSocketServer({ port: 0, host: '127.0.0.1' });
  await Promise.all([once(bridge, 'listening'), once(studio, 'listening')]);
  studio.on('connection', (ws) => {
    socket = ws;
    ws.on('message', (raw) => {
      const m = JSON.parse(raw);
      messages.push(m);
      if (m.cmd === 'getGlobalSettings') {
        ws.send(JSON.stringify({
          cmd: 'didReceiveGlobalSettings', uuid: APP_ID,
          settings: { bridgeUrl: `http://127.0.0.1:${bridge.address().port}` }
        }));
      }
    });
  });
  const app = fileURLToPath(new URL('../plugin/plugin/app.js', import.meta.url));
  plugin = spawn(process.execPath, [app, '127.0.0.1', String(studio.address().port), 'en'], {
    stdio: 'ignore',
    env: { ...process.env, HOME: mockHome, USERPROFILE: mockHome }
  });
  await until(() => messages.some((m) => m.cmd === 'getGlobalSettings'), 'plugin to connect');
});

after(() => {
  plugin?.kill();
  studio?.clients.forEach((c) => c.terminate());
  studio?.close();
  bridge?.closeAllConnections();
  bridge?.close();
  fs.rmSync(mockHome, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

test('cycling button turns pages, persists the page and wraps', async () => {
  event('add', 'providerquota', 'A', { param: { provider: 'cycle', cycleItems: ['claude', 'antigravity'] } });
  await iconMatching('A', />16%</);
  event('run', 'providerquota', 'A');
  await iconMatching('A', />96%</);
  await until(() => saved('A')?.cycleIndex === 1, 'page to be saved');
  assert.deepEqual(saved('A').cycleItems, ['claude', 'antigravity']);
  event('run', 'providerquota', 'A');
  await iconMatching('A', />16%</);
});

test('saved page is restored', async () => {
  event('add', 'sessioninfo', 'B', { param: { provider: 'cycle', cycleIndex: 2 } });
  await iconMatching('B', /96%[\s\S]*7d USED|7d USED[\s\S]*96%/);
});

test('inspector changes apply without losing the page', async () => {
  event('paramfromapp', 'sessioninfo', 'B', { param: { provider: 'cycle', viz: 'numeric', cycleIndex: 0 } });
  await iconMatching('B', /font-size="52"[^>]*>96%/);
});

test('quick action switches only cycling buttons', async () => {
  event('add', 'tokencounter', 'FIXED', { param: { provider: 'claude' } });
  event('add', 'quickaction', 'Q', { param: { actionType: 'cycle' } });
  await iconMatching('Q', /SWITCH/);
  event('run', 'quickaction', 'Q');
  await iconMatching('B', />CLD</);
  assert.equal(saved('FIXED'), undefined);
});

test('refresh reports success and stale data as an error', async () => {
  event('add', 'quickaction', 'R', { param: { label: 'Sync' } });
  await iconMatching('R', />Sync</);
  event('run', 'quickaction', 'R');
  await iconMatching('R', /SYNCED/);
  await iconMatching('R', />Sync</);
  refreshStale = true;
  event('run', 'quickaction', 'R');
  await iconMatching('R', /ERROR/);
});

test('one dropped request does not show the keys as offline', async () => {
  event('add', 'providerquota', 'D', { param: { provider: 'claude' } });
  await iconMatching('D', />16%</);
  const before = icons('D').length;
  dropNextGet = true;
  event('run', 'providerquota', 'D');
  await until(() => !dropNextGet && icons('D').length >= before + 2, 'the failed poll to be drawn');
  assert.ok(icons('D').slice(before).every((svg) => !/OFFLINE/.test(svg)));
  assert.equal(reusedConnections, 0, 'reused connections race with the keep-alive timeout');
});

test('session logs are re-read only when they change', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-deck-logs-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 's1.jsonl');
  const line = (id, n) => `${JSON.stringify({ timestamp: '2026-01-01T00:00:00Z', message: { id, model: 'm', usage: { input_tokens: n } } })}\n`;
  fs.writeFileSync(file, line('a', 10));

  const local = new LocalSessionsProvider();
  const parse = t.mock.method(local, '_parseLog');
  assert.equal(local.readClaudeCodeLogs(dir)[0].totalTokens, 10);
  local.readClaudeCodeLogs(dir);
  assert.equal(parse.mock.callCount(), 1);
  fs.appendFileSync(file, line('b', 5));
  assert.equal(local.readClaudeCodeLogs(dir)[0].totalTokens, 15);
  fs.rmSync(file);
  assert.equal(local.readClaudeCodeLogs(dir).length, 0);
});

// ─── Built plugin with its own bridge ────────────────────────────
test('the built plugin starts its bridge, which refuses other websites and stops with it', { timeout: 30000 }, async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-deck-test-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  buildPlugin(path.join(tmp, 'plugin'));
  // Empty home: no credentials, so nothing leaves this machine.
  const home = path.join(tmp, 'home');
  fs.mkdirSync(path.join(home, '.claude-deck'), { recursive: true });
  fs.writeFileSync(path.join(home, '.claude-deck', 'config.json'), JSON.stringify({ providers: { antigravity: { enabled: false } } }));

  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const url = `http://127.0.0.1:${probe.address().port}`;
  await new Promise((r) => probe.close(r));

  const host = new WebSocketServer({ port: 0, host: '127.0.0.1' });
  await once(host, 'listening');
  t.after(() => { host.clients.forEach((c) => c.terminate()); host.close(); });
  host.on('connection', (ws) => ws.on('message', (raw) => {
    if (JSON.parse(raw).cmd === 'getGlobalSettings') {
      ws.send(JSON.stringify({ cmd: 'didReceiveGlobalSettings', uuid: APP_ID, settings: { bridgeUrl: url } }));
    }
  }));

  const env = { ...process.env, HOME: home, USERPROFILE: home };
  for (const key of ['CLAUDE_SESSION_KEY', 'CLAUDE_OAUTH_TOKEN', 'ANTHROPIC_API_KEY', 'CLAUDE_DECK_PORT']) delete env[key];
  const child = spawn(process.execPath, [path.join(tmp, 'plugin', 'plugin', 'app.js'), '127.0.0.1', String(host.address().port), 'en'], { stdio: 'ignore', env });
  t.after(() => child.kill());

  const get = (pathname, options) => fetch(url + pathname, options).then((r) => r, () => null);
  const waitFor = async (check, what) => {
    for (let i = 0; i < 80; i++) {
      if (await check()) return;
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.fail(`timed out waiting for ${what}`);
  };
  await waitFor(async () => (await get('/api/health'))?.ok, 'bridge to start');

  const evil = { Origin: 'https://evil.example' };
  assert.equal((await get('/api/providers', { headers: evil })).status, 403);
  assert.equal((await get('/api/config', { method: 'PUT', headers: evil, body: '{}' })).status, 403);
  assert.equal((await get('/api/config', { headers: { Origin: 'null' } })).status, 403);
  assert.equal((await get('/api/providers', { headers: { Origin: 'null' } })).status, 200);
  assert.equal((await get('/api/action', { method: 'POST', headers: { Origin: url }, body: '{}' })).status, 200);
  const rebound = await new Promise((resolve, reject) =>
    http.get(`${url}/api/providers`, { headers: { Host: 'evil.example' } }, (r) => { r.resume(); resolve(r.statusCode); }).on('error', reject));
  assert.equal(rebound, 403);

  child.kill();
  await waitFor(async () => !(await get('/api/health')), 'bridge to stop');
});
