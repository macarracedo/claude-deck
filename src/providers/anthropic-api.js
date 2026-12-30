/**
 * Anthropic / Claude Usage Provider
 *
 * Fetches real Claude quota usage using (in order of preference):
 * 1. Claude Code CLI OAuth token (auto-read from ~/.claude/.credentials.json
 *    or explicit oauthToken) -> api.anthropic.com/api/oauth/usage
 *    with header `anthropic-beta: oauth-2025-04-20` (no Cloudflare challenges).
 * 2. claude.ai sessionKey cookie -> /api/organizations + /api/organizations/{id}/usage
 *    (minimal headers so Cloudflare does not flag the request).
 * 3. API key placeholder / fallback notice (Anthropic API keys do not expose
 *    claude.ai subscription quotas).
 */

import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const ANTHROPIC_USAGE_URL = 'https://api.anthropic.com/api/oauth/usage';
const CLAUDE_CREDENTIALS_PATH = path.join(os.homedir(), '.claude', '.credentials.json');

function toSeverity(pct) {
  if (pct >= 90) return 'critical';
  if (pct >= 75) return 'warning';
  return 'normal';
}

function normalizeExtraUsage(extra) {
  if (!extra || !extra.is_enabled) return { enabled: false };
  const decimals = typeof extra.decimal_places === 'number' ? extra.decimal_places : 2;
  const scale = Math.pow(10, decimals);
  const used = typeof extra.used_credits === 'number' ? extra.used_credits / scale : 0;
  const limit = typeof extra.monthly_limit === 'number' ? extra.monthly_limit / scale : 0;
  const pct = typeof extra.utilization === 'number'
    ? extra.utilization
    : (limit > 0 ? (used / limit) * 100 : 0);
  return {
    enabled: true,
    used,
    limit,
    percentUsed: pct,
    currency: extra.currency || 'USD',
    spendLimitReached: !!extra.spend_limit_reached
  };
}

function normalizeClaudeUsagePayload(raw, { source, providerName, organization = null, plan = 'pro' }) {
  const session = raw.five_hour || {};
  const weekly = raw.seven_day || {};
  const limits = Array.isArray(raw.limits) ? raw.limits : [];

  const sessionPct = Number(session.utilization_precise ?? session.utilization ?? 0);
  const weeklyPct = Number(weekly.utilization_precise ?? weekly.utilization ?? 0);

  const normalizedLimits = [];
  if (raw.five_hour) {
    normalizedLimits.push({
      id: 'five_hour',
      kind: 'session',
      group: 'session',
      label: '5h Session',
      percent: sessionPct,
      percentRemaining: Math.max(0, 100 - sessionPct),
      severity: toSeverity(sessionPct),
      resetsAt: session.resets_at || null
    });
  }
  if (raw.seven_day) {
    normalizedLimits.push({
      id: 'seven_day',
      kind: 'weekly_all',
      group: 'weekly',
      label: '7d Weekly',
      percent: weeklyPct,
      percentRemaining: Math.max(0, 100 - weeklyPct),
      severity: toSeverity(weeklyPct),
      resetsAt: weekly.resets_at || null
    });
  }
  for (const l of limits) {
    if (l.kind === 'session' || l.kind === 'weekly_all') continue;
    if (l.is_active === false) continue;
    const p = Number(l.percent_precise ?? l.percent ?? 0);
    normalizedLimits.push({
      id: l.kind,
      kind: l.kind,
      group: l.group || 'other',
      label: l.kind,
      percent: p,
      percentRemaining: Math.max(0, 100 - p),
      severity: l.severity || toSeverity(p),
      resetsAt: l.resets_at || null
    });
  }

  const mostUrgent = normalizedLimits.length > 0
    ? [...normalizedLimits].sort((a, b) => b.percent - a.percent)[0]
    : null;

  const extraUsage = normalizeExtraUsage(raw.extra_usage);

  return {
    id: 'claude',
    name: 'Claude',
    shortName: 'CLD',
    color: '#e94560',
    status: 'connected',
    provider: providerName,
    source,
    organization: organization || 'personal',
    timestamp: new Date().toISOString(),
    plan: plan || 'pro',
    session: {
      percentUsed: sessionPct,
      percentRemaining: Math.max(0, 100 - sessionPct),
      resetsAt: session.resets_at || null,
      label: '5h',
      severity: toSeverity(sessionPct)
    },
    weekly: {
      percentUsed: weeklyPct,
      percentRemaining: Math.max(0, 100 - weeklyPct),
      resetsAt: weekly.resets_at || null,
      label: '7d',
      severity: toSeverity(weeklyPct)
    },
    limits: normalizedLimits,
    mostUrgent,
    extraUsage,
    // Legacy fields for backward compat with older plugin/API callers
    usage: {
      messagesUsed: 0,
      messagesLimit: 0,
      messagesRemaining: 0,
      resetAt: session.resets_at || weekly.resets_at || null,
      percentUsed: sessionPct
    },
    error: null,
    raw
  };
}

const MIN_POLL_INTERVAL = 5 * 60000;
const FRESH_MS = 60000;
const CACHE_MAX_AGE = 60 * 60000;

export class AnthropicApiProvider {
  constructor(config = {}) {
    this.sessionKey = config.sessionKey || null;
    this.oauthToken = config.oauthToken || null;
    this.apiKey = config.apiKey || null;
    this.orgId = config.orgId || null;
    this.autoReadClaudeCredentials = config.autoReadClaudeCredentials !== false;
    // Anthropic rate-limits this endpoint: polling every minute gets mostly HTTP 429.
    this.pollInterval = Math.max(config.pollInterval || 0, MIN_POLL_INTERVAL);
    this.cachePath = config.cachePath || null; // last reading, shown after a restart until the next one
    this._lastSuccess = 0;
    this._failures = 0;
    this._timer = null;
    this._lastData = null;
    this._lastError = null;
    this._listeners = [];
  }

  /**
   * Discover OAuth credentials from ~/.claude/.credentials.json when enabled
   */
  _readClaudeCliCredentials() {
    if (!this.autoReadClaudeCredentials) return null;
    try {
      if (!fs.existsSync(CLAUDE_CREDENTIALS_PATH)) return null;
      const parsed = JSON.parse(fs.readFileSync(CLAUDE_CREDENTIALS_PATH, 'utf-8'));
      const oauth = parsed?.claudeAiOauth;
      if (!oauth?.accessToken) return null;
      const expired = typeof oauth.expiresAt === 'number' && Date.now() >= oauth.expiresAt;
      return {
        accessToken: oauth.accessToken,
        subscriptionType: oauth.subscriptionType || 'pro',
        rateLimitTier: oauth.rateLimitTier || null,
        organizationUuid: oauth.organizationUuid || null,
        expiresAt: oauth.expiresAt || null,
        expired
      };
    } catch {
      return null;
    }
  }

  /**
   * HTTPS GET to claude.ai with sessionKey cookie.
   * Deliberately omits Origin/Referer and full Chrome UA string to avoid Cloudflare bot blocks.
   */
  _claudeRequest(urlPath) {
    return new Promise((resolve) => {
      const options = {
        hostname: 'claude.ai',
        path: urlPath,
        method: 'GET',
        headers: {
          'Cookie': `sessionKey=${this.sessionKey}`,
          'Accept': 'application/json',
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
        }
      };

      const req = https.request(options, (res) => {
        let data = '';
        res.on('data', chunk => data += chunk);
        res.on('end', () => {
          if (res.statusCode === 200) {
            try {
              resolve({ ok: true, data: JSON.parse(data) });
            } catch (e) {
              resolve({ ok: false, error: `Parse error: ${e.message}`, body: data.substring(0, 300) });
            }
          } else {
            const isCloudflare = data.includes('Just a moment') || data.includes('cf-browser-verification') || data.includes('cloudflare');
            let errorMsg = `HTTP ${res.statusCode}`;
            if (isCloudflare) {
              errorMsg = `Cloudflare blocked (HTTP ${res.statusCode}) — try using Claude CLI OAuth instead of sessionKey.`;
            } else if (res.statusCode === 401) {
              errorMsg = 'Session key expired or invalid (HTTP 401). Get a fresh one from claude.ai cookies.';
            } else if (res.statusCode === 403) {
              errorMsg = 'Access denied (HTTP 403). Session key may be expired or invalid.';
            }
            console.log(`[claude] Request to ${urlPath} failed: ${errorMsg}`);
            resolve({ ok: false, status: res.statusCode, error: errorMsg, isCloudflare });
          }
        });
      });
      req.on('error', (e) => resolve({ ok: false, error: `Network error: ${e.message}` }));
      req.setTimeout(10000, () => { req.destroy(); resolve({ ok: false, error: 'Request timed out (10s)' }); });
      req.end();
    });
  }

  /**
   * Fetch usage from claude.ai using session cookie
   */
  async fetchWithSessionKey() {
    if (!this.sessionKey) return null;

    const orgsResult = await this._claudeRequest('/api/organizations');
    if (!orgsResult.ok) {
      this._lastError = {
        step: 'organizations',
        error: orgsResult.error,
        status: orgsResult.status || null,
        isCloudflare: orgsResult.isCloudflare || false,
        time: new Date().toISOString()
      };
      return null;
    }

    const orgs = orgsResult.data;
    if (!Array.isArray(orgs) || orgs.length === 0) {
      this._lastError = { step: 'organizations', error: 'No organizations found for sessionKey', time: new Date().toISOString() };
      return null;
    }

    const org = orgs.find(o => o.uuid === this.orgId) || orgs[0];
    const orgId = org?.uuid;
    if (!orgId) {
      this._lastError = { step: 'organizations', error: 'Could not determine organization ID', time: new Date().toISOString() };
      return null;
    }

    const usageResult = await this._claudeRequest(`/api/organizations/${orgId}/usage`);
    if (!usageResult.ok) {
      this._lastError = {
        step: 'usage',
        error: usageResult.error,
        status: usageResult.status || null,
        isCloudflare: usageResult.isCloudflare || false,
        time: new Date().toISOString()
      };
      return null;
    }

    this._lastError = null;
    const plan = org.billing_type === 'stripe_subscription' ? 'pro' : (org.billing_type || org.plan || 'pro');
    return normalizeClaudeUsagePayload(usageResult.data, {
      source: 'session-cookie',
      providerName: 'claude.ai',
      organization: org.name || 'unknown',
      plan
    });
  }

  /**
   * Fetch usage from Anthropic OAuth usage API using explicit or auto-discovered token
   */
  async fetchWithOAuth(explicitToken = null, meta = {}) {
    const token = explicitToken || this.oauthToken;
    if (!token) return null;

    return new Promise((resolve) => {
      const url = new URL(ANTHROPIC_USAGE_URL);
      const options = {
        hostname: url.hostname,
        path: url.pathname,
        method: 'GET',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Accept': 'application/json',
          'anthropic-beta': 'oauth-2025-04-20',
          'User-Agent': 'claude-deck/0.3.2'
        }
      };

      const req = https.request(options, (res) => {
        let data = '';
        res.on('data', chunk => data += chunk);
        res.on('end', () => {
          if (res.statusCode === 200) {
            try {
              const parsed = JSON.parse(data);
              this._lastError = null;
              resolve(normalizeClaudeUsagePayload(parsed, {
                source: meta.source || 'oauth',
                providerName: 'anthropic-oauth',
                organization: meta.organizationUuid || null,
                plan: meta.subscriptionType || 'pro'
              }));
            } catch (e) {
              this._lastError = { step: 'oauth-parse', error: `OAuth parse error: ${e.message}`, time: new Date().toISOString() };
              resolve(null);
            }
          } else {
            const msg = res.statusCode === 401
              ? 'OAuth token expired (HTTP 401). Run `claude auth login` or refresh token.'
              : `OAuth usage fetch failed (HTTP ${res.statusCode})`;
            this._lastError = { step: 'oauth', error: msg, status: res.statusCode, time: new Date().toISOString() };
            console.log(`[claude] ${msg}`);
            resolve(null);
          }
        });
      });
      req.on('error', (e) => {
        this._lastError = { step: 'oauth', error: `OAuth network error: ${e.message}`, time: new Date().toISOString() };
        resolve(null);
      });
      req.setTimeout(10000, () => {
        req.destroy();
        this._lastError = { step: 'oauth', error: 'OAuth request timed out (10s)', time: new Date().toISOString() };
        resolve(null);
      });
      req.end();
    });
  }

  hasAnyCredentials() {
    if (this.oauthToken || this.sessionKey || this.apiKey) return true;
    const cli = this._readClaudeCliCredentials();
    return !!(cli && !cli.expired);
  }

  getCredentialStatus() {
    const cli = this._readClaudeCliCredentials();
    return {
      hasSessionKey: !!this.sessionKey,
      hasOAuthToken: !!this.oauthToken,
      hasApiKey: !!this.apiKey,
      autoReadClaudeCredentials: this.autoReadClaudeCredentials,
      hasCliCredentials: !!cli,
      cliCredentialsExpired: !!cli?.expired,
      cliSubscriptionType: cli?.subscriptionType || null,
      cliExpiresAt: cli?.expiresAt ? new Date(cli.expiresAt).toISOString() : null
    };
  }

  /**
   * Latest usage. A reading under a minute old is returned as is unless `force` is set.
   */
  async fetch({ force = false } = {}) {
    if (!force && this._lastData && Date.now() - this._lastSuccess < FRESH_MS) return this._lastData;
    const data = await this._fetchNow();
    if (data.status === 'connected' && !data.stale) {
      this._lastSuccess = Date.now();
      this._failures = 0;
      this._saveCache(data);
    } else {
      this._failures++;
    }
    return data;
  }

  _saveCache(data) {
    if (!this.cachePath) return;
    try {
      const { raw, organization, ...rest } = data;
      fs.writeFileSync(this.cachePath, JSON.stringify(rest));
    } catch { /* only a convenience */ }
  }

  _loadCache() {
    if (!this.cachePath || this._lastData) return;
    try {
      const data = JSON.parse(fs.readFileSync(this.cachePath, 'utf-8'));
      if (Date.now() - new Date(data.timestamp).getTime() < CACHE_MAX_AGE) {
        this._lastData = data;
        this._notify(data);
      }
    } catch { /* no cache yet */ }
  }

  /** After a failure retry in 1, 2, 4... minutes, never slower than the normal interval. */
  _nextDelay() {
    if (this._failures === 0) return this.pollInterval;
    return Math.min(this.pollInterval, 60000 * 2 ** (this._failures - 1));
  }

  /** Try all available methods in priority order */
  async _fetchNow() {
    // 1. Explicit OAuth token override
    if (this.oauthToken) {
      const data = await this.fetchWithOAuth(this.oauthToken, { source: 'oauth-config' });
      if (data) {
        this._lastData = data;
        this._notify(data);
        return data;
      }
    }

    // 2. Auto-discovered Claude Code CLI OAuth credentials (~/.claude/.credentials.json)
    const cliCreds = this._readClaudeCliCredentials();
    if (cliCreds && !cliCreds.expired) {
      const data = await this.fetchWithOAuth(cliCreds.accessToken, {
        source: 'claude-cli-oauth',
        subscriptionType: cliCreds.subscriptionType,
        organizationUuid: cliCreds.organizationUuid
      });
      if (data) {
        this._lastData = data;
        this._notify(data);
        return data;
      }
    } else if (cliCreds?.expired && !this.sessionKey) {
      this._lastError = {
        step: 'oauth-cli',
        error: 'Claude CLI OAuth token expired. Run `claude` or `claude auth login` to refresh.',
        time: new Date().toISOString()
      };
    }

    // 3. claude.ai sessionKey cookie fallback
    if (this.sessionKey) {
      const data = await this.fetchWithSessionKey();
      if (data) {
        this._lastData = data;
        this._notify(data);
        return data;
      }
    }

    if (!this.hasAnyCredentials() && !this._lastError) {
      this._lastError = {
        step: 'config',
        error: 'No Claude credentials found. Log in with `claude` CLI or add a sessionKey in /settings.',
        time: new Date().toISOString()
      };
    }

    if (this._lastData) {
      return { ...this._lastData, stale: true, error: this._lastError };
    }
    return this._emptyUsage();
  }

  getLastData() {
    return this._lastData;
  }

  start() {
    if (this._timer) return this;
    this._loadCache();
    const run = async () => {
      const timer = this._timer;
      await this.fetch().catch((e) => { this._failures++; console.log(`[claude] ${e.message}`); });
      if (this._timer === timer) this._timer = setTimeout(run, this._nextDelay()); // unless stopped meanwhile
    };
    this._timer = setTimeout(run, 0);
    return this;
  }

  stop() {
    if (this._timer) {
      clearTimeout(this._timer);
      this._timer = null;
    }
  }

  onUpdate(callback) {
    this._listeners.push(callback);
    return () => {
      this._listeners = this._listeners.filter(l => l !== callback);
    };
  }

  _notify(data) {
    for (const listener of this._listeners) {
      try { listener(data); } catch (e) { console.error('[claude] listener error:', e); }
    }
  }

  _emptyUsage() {
    return {
      id: 'claude',
      name: 'Claude',
      shortName: 'CLD',
      color: '#e94560',
      status: 'error',
      provider: 'none',
      source: 'none',
      timestamp: new Date().toISOString(),
      plan: 'unknown',
      session: { percentUsed: 0, percentRemaining: 0, resetsAt: null, label: '5h', severity: 'unknown' },
      weekly: { percentUsed: 0, percentRemaining: 0, resetsAt: null, label: '7d', severity: 'unknown' },
      limits: [],
      mostUrgent: null,
      extraUsage: { enabled: false },
      usage: {
        messagesUsed: 0,
        messagesLimit: 0,
        messagesRemaining: 0,
        resetAt: null,
        percentUsed: 0
      },
      error: this._lastError
    };
  }
}
