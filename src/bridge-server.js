/**
 * Claude Deck Bridge Server v2
 *
 * HTTP bridge between data providers and the Ulanzi Studio plugin.
 * Provides real Claude usage data via the Anthropic API and local session scanning.
 */

import http from 'node:http';
import { loadConfig, saveConfig, getConfigPath } from './config.js';
import { AnthropicApiProvider } from './providers/anthropic-api.js';
import { LocalSessionsProvider } from './providers/local-sessions.js';
import { getSettingsHTML } from './settings-page.js';

const config = loadConfig();

// State
let apiUsage = null;
let localData = null;
let lastError = null;

// Initialize providers
const apiProvider = new AnthropicApiProvider({
  sessionKey: config.providers.sessionKey,
  oauthToken: config.providers.oauthToken,
  apiKey: config.providers.apiKey,
  orgId: config.providers.orgId,
  pollInterval: config.providers.pollInterval
});

const localProvider = new LocalSessionsProvider({
  pollInterval: config.localSessions.pollInterval,
  paths: config.localSessions.customPaths
});

// Listen for updates
apiProvider.onUpdate(data => {
  apiUsage = data;
  const sPct = data.session?.percentUsed ?? data.usage?.percentUsed ?? 0;
  const wPct = data.weekly?.percentUsed ?? 0;
  console.log(`[bridge] API usage updated: session ${sPct.toFixed?.(1) ?? sPct}%, weekly ${wPct.toFixed?.(1) ?? wPct}% (source: ${data.source})`);
});

// Only log local scan changes, not every poll
let _lastLocalLog = '';
localProvider.onUpdate(data => {
  localData = data;
  const sig = `${data.totalSessions}:${data.activeSessions}`;
  if (sig !== _lastLocalLog) {
    _lastLocalLog = sig;
    console.log(`[bridge] Local scan: ${data.totalSessions} sessions, ${data.activeSessions} active`);
  }
});

// CORS headers
function setCors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}

function json(res, data, status = 200) {
  setCors(res);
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

// Route handlers
const routes = {
  // Health check
  'GET /api/health': (_req, res) => {
    json(res, {
      status: 'ok',
      version: '0.2.0',
      uptime: process.uptime(),
      providers: {
        api: {
          connected: !!apiUsage,
          source: apiUsage?.source || 'none',
          lastUpdate: apiUsage?.timestamp || null
        },
        local: {
          connected: !!localData,
          sessionsFound: localData?.totalSessions || 0,
          searchPaths: localData?.searchPaths || []
        }
      }
    });
  },

  // Combined usage data (main endpoint for the plugin)
  'GET /api/usage': (_req, res) => {
    json(res, {
      timestamp: new Date().toISOString(),
      api: apiUsage || { status: 'no_data', message: 'Configure a sessionKey, OAuth token, or API key' },
      local: localData || { status: 'no_data', totalSessions: 0 },
      config: {
        hasSessionKey: !!config.providers.sessionKey,
        hasOAuthToken: !!config.providers.oauthToken,
        hasApiKey: !!config.providers.apiKey
      }
    });
  },

  // Token/quota usage — session (5h) and weekly (7d) utilization
  'GET /api/tokens': (_req, res) => {
    if (apiUsage?.session || apiUsage?.usage) {
      const sPct = apiUsage.session?.percentUsed ?? apiUsage.usage?.percentUsed ?? 0;
      const wPct = apiUsage.weekly?.percentUsed ?? 0;
      json(res, {
        // New fields
        sessionPercent: sPct,
        weeklyPercent: wPct,
        sessionResetsAt: apiUsage.session?.resetsAt || apiUsage.usage?.resetAt || null,
        weeklyResetsAt: apiUsage.weekly?.resetsAt || null,
        severity: apiUsage.mostUrgent?.severity || 'normal',
        limits: apiUsage.limits || [],
        extraUsage: apiUsage.extraUsage || { enabled: false },
        // Legacy fields for backward compat
        used: 0,
        limit: 0,
        remaining: 0,
        percentUsed: sPct,
        resetAt: apiUsage.session?.resetsAt || apiUsage.usage?.resetAt || null,
        plan: apiUsage.plan || 'unknown',
        source: apiUsage.source || 'unknown',
        timestamp: apiUsage.timestamp
      });
    } else {
      json(res, {
        sessionPercent: 0, weeklyPercent: 0,
        sessionResetsAt: null, weeklyResetsAt: null,
        severity: 'unknown', limits: [], extraUsage: { enabled: false },
        used: 0, limit: 0, remaining: 0, percentUsed: 0,
        resetAt: null, plan: 'unknown',
        source: 'none',
        error: apiProvider._lastError || null,
        message: apiProvider._lastError?.error || 'No API data yet. Configure credentials in ~/.claude-deck/config.json',
        configPath: getConfigPath()
      });
    }
  },

  // Sessions from local scanning
  'GET /api/sessions': (_req, res) => {
    json(res, {
      timestamp: new Date().toISOString(),
      totalSessions: localData?.totalSessions || 0,
      activeSessions: localData?.activeSessions || 0,
      sessions: localData?.sessions || [],
      tokens: localData?.tokens || { totalIn: 0, totalOut: 0, total: 0 }
    });
  },

  // Configuration management
  'GET /api/config': (_req, res) => {
    // Return config WITHOUT sensitive values
    const safe = {
      bridge: config.bridge,
      providers: {
        hasSessionKey: !!config.providers.sessionKey,
        hasOAuthToken: !!config.providers.oauthToken,
        hasApiKey: !!config.providers.apiKey,
        pollInterval: config.providers.pollInterval
      },
      localSessions: config.localSessions,
      display: config.display,
      configPath: getConfigPath()
    };
    json(res, safe);
  },

  'PUT /api/config': async (req, res) => {
    const body = await readBody(req);
    // Merge updates into config
    if (body.providers) {
      if (body.providers.sessionKey !== undefined) config.providers.sessionKey = body.providers.sessionKey;
      if (body.providers.oauthToken !== undefined) config.providers.oauthToken = body.providers.oauthToken;
      if (body.providers.apiKey !== undefined) config.providers.apiKey = body.providers.apiKey;
      if (body.providers.pollInterval !== undefined) config.providers.pollInterval = body.providers.pollInterval;
      // Update the API provider with new credentials
      apiProvider.sessionKey = config.providers.sessionKey;
      apiProvider.oauthToken = config.providers.oauthToken;
      apiProvider.apiKey = config.providers.apiKey;
      // Force a refresh and start polling if not already running
      apiProvider.fetch().then(data => {
        if (data && data.source !== 'none') {
          apiUsage = data;
          console.log(`[bridge] ✅ Credentials saved — data source: ${data.source}`);
        } else {
          const err = apiProvider._lastError;
          console.log(`[bridge] ⚠️ Credentials saved but fetch failed: ${err?.error || 'unknown reason'}`);
        }
      }).catch(e => { console.log(`[bridge] ❌ Credential test failed: ${e.message}`); });
      // Start polling if provider wasn't running
      if (!apiProvider._timer && (config.providers.sessionKey || config.providers.oauthToken || config.providers.apiKey)) {
        apiProvider.start();
        console.log('[bridge] API provider started after credential update');
      }
    }
    if (body.localSessions) {
      Object.assign(config.localSessions, body.localSessions);
    }
    if (body.display) {
      Object.assign(config.display, body.display);
    }

    const saved = saveConfig(config);
    json(res, { saved, configPath: getConfigPath() });
  },

  // Quick action trigger (from physical button)
  'POST /api/action': async (req, res) => {
    const body = await readBody(req);
    const action = body.action || 'refresh';

    switch (action) {
      case 'refresh':
        try {
          const data = await apiProvider.fetch();
          apiUsage = data;
          localProvider.scan();
          json(res, { success: true, action: 'refresh' });
        } catch (e) {
          json(res, { success: false, error: e.message }, 500);
        }
        break;
      default:
        json(res, { success: false, error: `Unknown action: ${action}` }, 400);
    }
  }
};

// Server
const server = http.createServer(async (req, res) => {
  // Handle CORS preflight
  if (req.method === 'OPTIONS') {
    setCors(res);
    res.writeHead(204);
    res.end();
    return;
  }

  const url = req.url?.split('?')[0];

  // Settings web UI
  if (req.method === 'GET' && (url === '/settings' || url === '/settings/')) {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(getSettingsHTML());
    return;
  }

  // Redirect root to settings
  if (req.method === 'GET' && url === '/') {
    res.writeHead(302, { Location: '/settings' });
    res.end();
    return;
  }

  const key = `${req.method} ${url}`;
  const handler = routes[key];

  if (handler) {
    try {
      await handler(req, res);
    } catch (e) {
      console.error(`[bridge] Error in ${key}:`, e);
      json(res, { error: e.message }, 500);
    }
  } else {
    json(res, { error: 'Not found', routes: Object.keys(routes) }, 404);
  }
});

// Start
const PORT = config.bridge.port;
const HOST = config.bridge.host;

server.listen(PORT, HOST, () => {
  console.log(`\n🎛️  Claude Deck Bridge v0.2.0`);
  console.log(`   http://${HOST}:${PORT}`);
  console.log(`   Settings: http://${HOST}:${PORT}/settings`);
  console.log(`   Config: ${getConfigPath()}\n`);

  // Start providers
  if (config.providers.sessionKey || config.providers.oauthToken || config.providers.apiKey) {
    apiProvider.start();
    console.log('   📡 API provider started');
  } else {
    console.log('   ⚠️  No API credentials configured');
    console.log(`   Edit ${getConfigPath()} to add sessionKey, oauthToken, or apiKey\n`);
  }

  if (config.localSessions.enabled) {
    localProvider.start();
    console.log('   🔍 Local session scanner started');
  }

  console.log('');
});

// Graceful shutdown
process.on('SIGINT', () => {
  console.log('\n[bridge] Shutting down...');
  apiProvider.stop();
  localProvider.stop();
  server.close(() => process.exit(0));
});

process.on('SIGTERM', () => {
  apiProvider.stop();
  localProvider.stop();
  server.close(() => process.exit(0));
});
