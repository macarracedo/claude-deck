/**
 * Claude Deck Bridge Server v0.3.1
 *
 * Multi-provider CodexBar-style HTTP bridge between AI usage providers
 * (Claude, Antigravity CLI, local sessions) and the Ulanzi Studio D200X plugin.
 */

import http from 'node:http';
import path from 'node:path';
import { loadConfig, saveConfig, getConfigPath } from './config.js';
import { AnthropicApiProvider, AntigravityProvider, LocalSessionsProvider } from './providers/index.js';
import { getSettingsHTML } from './settings-page.js';

const VERSION = '0.3.1';
const config = loadConfig();

// Provider state
let claudeData = null;
let antigravityData = null;
let localData = null;

// Initialize providers
const claudeProvider = new AnthropicApiProvider({
  sessionKey: config.providers.sessionKey,
  oauthToken: config.providers.oauthToken,
  apiKey: config.providers.apiKey,
  orgId: config.providers.orgId,
  autoReadClaudeCredentials: config.providers.autoReadClaudeCredentials,
  pollInterval: config.providers.pollInterval,
  cachePath: path.join(path.dirname(getConfigPath()), 'claude-usage.json')
});

const antigravityProvider = new AntigravityProvider({
  enabled: config.providers.antigravity?.enabled !== false,
  binaryPath: config.providers.antigravity?.binaryPath || null,
  pollInterval: config.providers.antigravity?.pollInterval || 60000
});

const localProvider = new LocalSessionsProvider({
  pollInterval: config.localSessions.pollInterval,
  paths: config.localSessions.customPaths
});

// Listen for updates
claudeProvider.onUpdate(data => {
  claudeData = data;
  const sPct = data.session?.percentUsed ?? 0;
  const wPct = data.weekly?.percentUsed ?? 0;
  console.log(`[bridge] Claude updated: 5h ${sPct.toFixed(1)}%, 7d ${wPct.toFixed(1)}% (${data.source})`);
});

antigravityProvider.onUpdate(data => {
  antigravityData = data;
  const wRem = data.weekly?.percentRemaining ?? data.usage?.percentRemaining ?? 0;
  const wUsed = data.weekly?.percentUsed ?? data.usage?.percentUsed ?? 0;
  console.log(`[bridge] Antigravity updated: ${wUsed.toFixed(1)}% used / ${wRem.toFixed(1)}% left (${data.sessions?.active || 0} active)`);
});

let _lastLocalLog = '';
localProvider.onUpdate(data => {
  localData = data;
  const sig = `${data.totalSessions}:${data.activeSessions}:${data.tokens?.total || 0}`;
  if (sig !== _lastLocalLog) {
    _lastLocalLog = sig;
    console.log(`[bridge] Local scan: ${data.totalSessions} sessions, ${data.activeSessions} active, ${data.tokens?.total || 0} tokens`);
  }
});

// Strip heavy raw API responses and account details before sending to plugin/UI
function publicSnapshot(data) {
  if (!data) return null;
  const { raw, organization, ...rest } = data; // the organization name often contains the account email
  return rest;
}

function getProvidersList() {
  const claude = claudeData ? publicSnapshot(claudeData) : {
    id: 'claude',
    name: 'Claude',
    shortName: 'CLD',
    color: '#e94560',
    status: claudeProvider._lastError ? 'error' : 'loading',
    source: 'none',
    plan: 'unknown',
    session: { percentUsed: 0, percentRemaining: 0, resetsAt: null, label: '5h', severity: 'unknown' },
    weekly: { percentUsed: 0, percentRemaining: 0, resetsAt: null, label: '7d', severity: 'unknown' },
    limits: [],
    mostUrgent: null,
    extraUsage: { enabled: false },
    error: claudeProvider._lastError
  };

  // Attach local Claude session summary to Claude card
  claude.sessions = {
    total: localData?.totalSessions || 0,
    active: localData?.activeSessions || 0,
    tokensTotal: localData?.tokens?.total || 0,
    tokensIn: localData?.tokens?.totalIn || 0,
    tokensOut: localData?.tokens?.totalOut || 0,
    cacheRead: localData?.tokens?.cacheRead || 0,
    cacheWrite: localData?.tokens?.cacheWrite || 0
  };

  const agy = antigravityData ? publicSnapshot(antigravityData) : {
    id: 'antigravity',
    name: 'Antigravity CLI',
    shortName: 'AGY',
    color: '#4fc3f7',
    status: antigravityProvider.enabled ? (antigravityProvider._lastError ? 'error' : 'loading') : 'disabled',
    source: 'none',
    plan: 'unknown',
    session: null,
    weekly: null,
    limits: [],
    mostUrgent: null,
    extraUsage: { enabled: false },
    sessions: { total: 0, active: 0, items: [] },
    error: antigravityProvider._lastError
  };

  return [claude, agy];
}

function getProvidersSummary() {
  const providers = getProvidersList();
  const connected = providers.filter(p => p.status === 'connected');
  const urgentCandidates = connected
    .map(p => p.mostUrgent ? { providerId: p.id, providerName: p.name, ...p.mostUrgent } : null)
    .filter(Boolean)
    .sort((a, b) => b.percent - a.percent);

  const totalActiveSessions = providers.reduce((sum, p) => sum + (p.sessions?.active || 0), 0);
  const totalSessions = providers.reduce((sum, p) => sum + (p.sessions?.total || 0), 0);

  return {
    timestamp: new Date().toISOString(),
    summary: {
      connectedCount: connected.length,
      totalCount: providers.length,
      totalSessions,
      activeSessions: totalActiveSessions,
      mostUrgent: urgentCandidates[0] || null
    },
    providers
  };
}

function formatTokensResponse(providerId = 'claude') {
  const list = getProvidersList();
  const target = list.find(p => p.id === providerId) || list[0];

  if (target && target.status === 'connected') {
    const sPct = target.session?.percentUsed ?? target.weekly?.percentUsed ?? 0;
    const wPct = target.weekly?.percentUsed ?? 0;
    return {
      provider: target.id,
      providerName: target.name,
      sessionPercent: target.session?.percentUsed ?? null,
      weeklyPercent: wPct,
      weeklyRemaining: target.weekly?.percentRemaining ?? Math.max(0, 100 - wPct),
      sessionResetsAt: target.session?.resetsAt || null,
      weeklyResetsAt: target.weekly?.resetsAt || null,
      severity: target.mostUrgent?.severity || 'normal',
      limits: target.limits || [],
      extraUsage: target.extraUsage || { enabled: false },
      // Legacy fields for backward compat
      used: 0,
      limit: 0,
      remaining: 0,
      percentUsed: sPct,
      resetAt: target.session?.resetsAt || target.weekly?.resetsAt || null,
      plan: target.plan || 'unknown',
      source: target.source || 'unknown',
      timestamp: target.timestamp
    };
  }

  return {
    provider: target?.id || providerId,
    providerName: target?.name || providerId,
    sessionPercent: 0,
    weeklyPercent: 0,
    weeklyRemaining: 0,
    sessionResetsAt: null,
    weeklyResetsAt: null,
    severity: 'unknown',
    limits: [],
    extraUsage: { enabled: false },
    used: 0,
    limit: 0,
    remaining: 0,
    percentUsed: 0,
    resetAt: null,
    plan: 'unknown',
    source: 'none',
    error: target?.error || null,
    message: target?.error?.error || 'No API data yet.',
    configPath: getConfigPath()
  };
}

/**
 * The bridge exposes usage data and settings, so other websites must not reach it.
 * Returns null when the request is refused, otherwise the CORS headers to send.
 */
function accessHeaders(req, pathname) {
  // A foreign Host means DNS rebinding (unless the user chose to listen beyond localhost).
  const loopback = ['127.0.0.1', 'localhost'];
  const host = String(req.headers.host || '').replace(/:\d+$/, '');
  if (loopback.includes(config.bridge.host) && !loopback.includes(host)) return null;

  const origin = req.headers.origin;
  if (!origin || origin === `http://${req.headers.host}`) return {};

  // Ulanzi Studio's inspectors are file:// pages; they only need the quota summary.
  const isLocalFile = origin === 'null' || origin === 'file://';
  if (isLocalFile && req.method === 'GET' && pathname === '/api/providers') {
    return { 'Access-Control-Allow-Origin': '*' };
  }
  return null;
}

function json(res, data, status = 200) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString())); }
      catch { resolve({}); }
    });
    req.on('error', reject);
  });
}

async function refreshAll(options) {
  const [c, a] = await Promise.all([
    claudeProvider.fetch(options),
    antigravityProvider.enabled ? antigravityProvider.fetch() : Promise.resolve(null)
  ]);
  if (c && c.source !== 'none') claudeData = c;
  if (a && a.status !== 'disabled') antigravityData = a;
  if (config.localSessions.enabled) localProvider.scan();
  return getProvidersSummary();
}

// Route handlers
const routes = {
  'GET /api/health': (_req, res) => {
    const claudeCreds = claudeProvider.getCredentialStatus();
    json(res, {
      status: 'ok',
      version: VERSION,
      uptime: process.uptime(),
      providers: {
        claude: {
          connected: claudeData?.status === 'connected',
          source: claudeData?.source || 'none',
          lastUpdate: claudeData?.timestamp || null,
          credentials: claudeCreds
        },
        antigravity: {
          enabled: antigravityProvider.enabled,
          connected: antigravityData?.status === 'connected',
          source: antigravityData?.source || 'none',
          binary: antigravityProvider.getBinary(),
          lastUpdate: antigravityData?.timestamp || null
        },
        // Backward compat
        api: {
          connected: claudeData?.status === 'connected',
          source: claudeData?.source || 'none',
          lastUpdate: claudeData?.timestamp || null
        },
        local: {
          connected: !!localData,
          sessionsFound: localData?.totalSessions || 0,
          activeSessions: localData?.activeSessions || 0,
          searchPaths: localData?.searchPaths || []
        }
      }
    });
  },

  // Unified CodexBar-style multi-provider endpoint
  'GET /api/providers': (_req, res) => {
    json(res, getProvidersSummary());
  },

  'GET /api/providers/claude': (_req, res) => {
    const p = getProvidersList().find(x => x.id === 'claude');
    json(res, p);
  },

  'GET /api/providers/antigravity': (_req, res) => {
    const p = getProvidersList().find(x => x.id === 'antigravity');
    json(res, p);
  },

  // Combined usage data
  'GET /api/usage': (_req, res) => {
    const multi = getProvidersSummary();
    json(res, {
      timestamp: multi.timestamp,
      summary: multi.summary,
      providers: multi.providers,
      api: claudeData ? publicSnapshot(claudeData) : { status: 'no_data', message: claudeProvider._lastError?.error || 'No Claude data yet' },
      local: localData || { status: 'no_data', totalSessions: 0 },
      config: claudeProvider.getCredentialStatus()
    });
  },

  // Token/quota usage (supports ?provider=claude|antigravity)
  'GET /api/tokens': (_req, res, query) => {
    const providerId = query.get('provider') || 'claude';
    json(res, formatTokensResponse(providerId));
  },

  // Combined sessions from Claude local scan + Antigravity CLI conversations
  'GET /api/sessions': (_req, res) => {
    const agySessions = antigravityData?.sessions?.items || [];
    const claudeSessions = localData?.sessions || [];
    const all = [...agySessions, ...claudeSessions];
    const active = all.filter(s =>
      s.status === 'active' ||
      (s.lastActivity && (Date.now() - new Date(s.lastActivity).getTime()) < 300000)
    ).length;

    json(res, {
      timestamp: new Date().toISOString(),
      totalSessions: all.length,
      activeSessions: active,
      byProvider: {
        claude: {
          total: claudeSessions.length,
          active: localData?.activeSessions || 0
        },
        antigravity: {
          total: agySessions.length,
          active: antigravityData?.sessions?.active || 0
        }
      },
      sessions: all,
      tokens: localData?.tokens || { totalIn: 0, totalOut: 0, cacheRead: 0, cacheWrite: 0, total: 0 }
    });
  },

  // Configuration management (no secrets returned)
  'GET /api/config': (_req, res) => {
    const claudeCreds = claudeProvider.getCredentialStatus();
    json(res, {
      bridge: config.bridge,
      providers: {
        ...claudeCreds,
        pollInterval: config.providers.pollInterval,
        antigravity: {
          enabled: antigravityProvider.enabled,
          binaryPath: config.providers.antigravity?.binaryPath || null,
          resolvedBinary: antigravityProvider.getBinary(),
          pollInterval: config.providers.antigravity?.pollInterval || 60000
        }
      },
      localSessions: config.localSessions,
      display: config.display,
      configPath: getConfigPath()
    });
  },

  'PUT /api/config': async (req, res) => {
    const body = await readBody(req);

    if (body.providers) {
      if (body.providers.sessionKey !== undefined) {
        config.providers.sessionKey = body.providers.sessionKey || null;
        claudeProvider.sessionKey = config.providers.sessionKey;
      }
      if (body.providers.oauthToken !== undefined) {
        config.providers.oauthToken = body.providers.oauthToken || null;
        claudeProvider.oauthToken = config.providers.oauthToken;
      }
      if (body.providers.apiKey !== undefined) {
        config.providers.apiKey = body.providers.apiKey || null;
        claudeProvider.apiKey = config.providers.apiKey;
      }
      if (body.providers.orgId !== undefined) {
        config.providers.orgId = body.providers.orgId || null;
        claudeProvider.orgId = config.providers.orgId;
      }
      if (body.providers.autoReadClaudeCredentials !== undefined) {
        config.providers.autoReadClaudeCredentials = !!body.providers.autoReadClaudeCredentials;
        claudeProvider.autoReadClaudeCredentials = config.providers.autoReadClaudeCredentials;
      }
      if (body.providers.pollInterval !== undefined) {
        config.providers.pollInterval = Number(body.providers.pollInterval) || 60000;
      }
      if (body.providers.antigravity) {
        config.providers.antigravity = {
          ...config.providers.antigravity,
          ...body.providers.antigravity
        };
        if (body.providers.antigravity.enabled !== undefined) {
          antigravityProvider.enabled = !!body.providers.antigravity.enabled;
        }
        if (body.providers.antigravity.binaryPath !== undefined) {
          antigravityProvider.binaryPath = body.providers.antigravity.binaryPath || null;
        }
        if (antigravityProvider.enabled) antigravityProvider.start();
        else antigravityProvider.stop();
      }

      if (!claudeProvider._timer && claudeProvider.hasAnyCredentials()) {
        claudeProvider.start();
      }
    }

    if (body.localSessions) Object.assign(config.localSessions, body.localSessions);
    if (body.display) Object.assign(config.display, body.display);

    const saved = saveConfig(config);
    const refreshed = await refreshAll({ force: true }); // credentials may have changed
    json(res, { saved, configPath: getConfigPath(), providers: refreshed.providers });
  },

  'POST /api/action': async (req, res) => {
    const body = await readBody(req);
    const action = body.action || 'refresh';

    switch (action) {
      case 'refresh': {
        const result = await refreshAll();
        json(res, { success: true, action: 'refresh', summary: result.summary });
        break;
      }
      default:
        json(res, { success: false, error: `Unknown action: ${action}` }, 400);
    }
  }
};

// Server
const server = http.createServer(async (req, res) => {
  const parsedUrl = new URL(req.url || '/', `http://${config.bridge.host}:${config.bridge.port}`);
  const pathname = parsedUrl.pathname;

  const headers = accessHeaders(req, pathname);
  if (!headers) {
    json(res, { error: 'Forbidden' }, 403);
    return;
  }
  for (const [name, value] of Object.entries(headers)) res.setHeader(name, value);

  if (req.method === 'GET' && (pathname === '/settings' || pathname === '/settings/')) {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(getSettingsHTML());
    return;
  }

  if (req.method === 'GET' && pathname === '/') {
    res.writeHead(302, { Location: '/settings' });
    res.end();
    return;
  }

  const key = `${req.method} ${pathname}`;
  const handler = routes[key];

  if (handler) {
    try {
      await handler(req, res, parsedUrl.searchParams);
    } catch (e) {
      console.error(`[bridge] Error in ${key}:`, e);
      json(res, { error: e.message }, 500);
    }
  } else {
    json(res, { error: 'Not found', routes: Object.keys(routes) }, 404);
  }
});

const PORT = config.bridge.port;
const HOST = config.bridge.host;

server.on('error', (e) => {
  console.error(e.code === 'EADDRINUSE' ? `[bridge] Port ${PORT} is already in use` : `[bridge] ${e.message}`);
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  console.log(`\n🎛️  Claude Deck Bridge v${VERSION} (Multi-Provider)`);
  console.log(`   http://${HOST}:${PORT}`);
  console.log(`   Settings:  http://${HOST}:${PORT}/settings`);
  console.log(`   Providers: http://${HOST}:${PORT}/api/providers`);
  console.log(`   Config:    ${getConfigPath()}\n`);

  // Start Claude provider (auto-discovers Claude CLI OAuth creds if present)
  if (claudeProvider.hasAnyCredentials()) {
    claudeProvider.start();
    console.log('   📡 Claude provider started');
  } else {
    console.log('   ⚠️  No Claude credentials found (log in via `claude` or add sessionKey in /settings)');
  }

  // Start Antigravity CLI provider
  if (antigravityProvider.enabled) {
    antigravityProvider.start();
    console.log(`   🚀 Antigravity CLI provider started (${antigravityProvider.getBinary()})`);
  }

  // Start local session scanner
  if (config.localSessions.enabled) {
    localProvider.start();
    console.log('   🔍 Local session scanner started');
  }

  console.log('');
});

function shutdown() {
  console.log('\n[bridge] Shutting down...');
  claudeProvider.stop();
  antigravityProvider.stop();
  localProvider.stop();
  server.close(() => process.exit(0));
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
// When the Ulanzi plugin started us, stop together with it.
process.on('disconnect', () => process.exit(0));
