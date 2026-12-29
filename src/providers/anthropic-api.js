/**
 * Anthropic API Usage Provider
 *
 * Fetches real usage data from Anthropic's API.
 * Inspired by CodexBar's approach.
 *
 * Data sources (in order of preference):
 * 1. OAuth usage API (api.anthropic.com/api/oauth/usage) — requires OAuth token
 * 2. Session cookie from claude.ai — reads usage from settings endpoint
 * 3. API key — for token counting on API calls
 */

import https from 'node:https';
import http from 'node:http';

const ANTHROPIC_USAGE_URL = 'https://api.anthropic.com/api/oauth/usage';
const CLAUDE_AI_ORGS_URL = 'https://claude.ai/api/organizations';
// Usage endpoint requires orgId: /api/organizations/{orgId}/usage

export class AnthropicApiProvider {
  constructor(config = {}) {
    this.sessionKey = config.sessionKey || null;    // claude.ai sessionKey cookie
    this.oauthToken = config.oauthToken || null;    // OAuth token (from Claude CLI)
    this.apiKey = config.apiKey || null;             // Anthropic API key
    this.orgId = config.orgId || null;
    this.pollInterval = config.pollInterval || 60000; // 1 minute
    this._timer = null;
    this._lastData = null;
    this._lastError = null;
    this._listeners = [];
  }

  /**
   * Make an HTTPS GET request to claude.ai with session cookie
   */
  _claudeRequest(urlPath) {
    return new Promise((resolve, reject) => {
      const options = {
        hostname: 'claude.ai',
        path: urlPath,
        method: 'GET',
        headers: {
          'Cookie': `sessionKey=${this.sessionKey}`,
          'Accept': 'application/json',
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          'Referer': 'https://claude.ai/',
          'Origin': 'https://claude.ai'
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
            // Detect Cloudflare challenge vs real API error
            const isCloudflare = data.includes('Just a moment') || data.includes('cf-browser-verification') || data.includes('cloudflare');
            const bodyPreview = data.substring(0, 300);
            let errorMsg = `HTTP ${res.statusCode}`;
            if (isCloudflare) {
              errorMsg = `Cloudflare blocked (HTTP ${res.statusCode}) — your network/IP may be flagged. Try refreshing your sessionKey.`;
            } else if (res.statusCode === 401) {
              errorMsg = 'Session key expired or invalid (HTTP 401). Get a fresh one from claude.ai cookies.';
            } else if (res.statusCode === 403) {
              errorMsg = `Access denied (HTTP 403). Session key may be expired or invalid.`;
            }
            console.log(`[api] Request to ${urlPath} failed: ${errorMsg}`);
            console.log(`[api] Response body preview: ${bodyPreview.replace(/\n/g, ' ').substring(0, 200)}`);
            resolve({ ok: false, status: res.statusCode, error: errorMsg, isCloudflare, body: bodyPreview });
          }
        });
      });
      req.on('error', (e) => {
        console.log(`[api] Network error on ${urlPath}: ${e.message}`);
        resolve({ ok: false, error: `Network error: ${e.message}` });
      });
      req.setTimeout(10000, () => { req.destroy(); resolve({ ok: false, error: 'Request timed out (10s)' }); });
      req.end();
    });
  }

  /**
   * Fetch usage data from claude.ai using session cookie
   * Two-step: 1) GET /api/organizations → orgId, 2) GET /api/organizations/{orgId}/usage
   */
  async fetchWithSessionKey() {
    if (!this.sessionKey) return null;

    // Step 1: Get organization ID
    const orgsResult = await this._claudeRequest('/api/organizations');
    if (!orgsResult.ok) {
      this._lastError = {
        step: 'organizations',
        error: orgsResult.error,
        status: orgsResult.status || null,
        isCloudflare: orgsResult.isCloudflare || false,
        time: new Date().toISOString()
      };
      console.log(`[api] ❌ Failed to fetch organizations: ${orgsResult.error}`);
      return null;
    }

    const orgs = orgsResult.data;
    if (!Array.isArray(orgs) || orgs.length === 0) {
      console.log('[api] No organizations found for this sessionKey');
      return null;
    }

    // Use the configured orgId, or fall back to the first org
    const orgId = this.orgId || orgs[0]?.uuid;
    if (!orgId) {
      console.log('[api] Could not determine organization ID');
      return null;
    }

    const orgName = orgs.find(o => o.uuid === orgId)?.name || orgs[0]?.name || 'unknown';
    console.log(`[api] Using org: ${orgName} (${orgId})`);

    // Step 2: Get usage data
    const usageResult = await this._claudeRequest(`/api/organizations/${orgId}/usage`);
    if (!usageResult.ok) {
      this._lastError = {
        step: 'usage',
        error: usageResult.error,
        status: usageResult.status || null,
        isCloudflare: usageResult.isCloudflare || false,
        time: new Date().toISOString()
      };
      console.log(`[api] ❌ Failed to fetch usage: ${usageResult.error}`);
      return null;
    }

    // Success — clear errors
    this._lastError = null;
    return this._normalizeClaudeAiUsage(usageResult.data, orgName);
  }

  /**
   * Fetch usage from OAuth usage API
   */
  async fetchWithOAuth() {
    if (!this.oauthToken) return null;

    return new Promise((resolve, reject) => {
      const url = new URL(ANTHROPIC_USAGE_URL);
      const options = {
        hostname: url.hostname,
        path: url.pathname,
        method: 'GET',
        headers: {
          'Authorization': `Bearer ${this.oauthToken}`,
          'Accept': 'application/json',
          'User-Agent': 'claude-deck/0.2.0'
        }
      };

      const req = https.request(options, (res) => {
        let data = '';
        res.on('data', chunk => data += chunk);
        res.on('end', () => {
          try {
            if (res.statusCode === 200) {
              const parsed = JSON.parse(data);
              resolve(this._normalizeOAuthUsage(parsed));
            } else {
              console.log(`[api] OAuth fetch failed: HTTP ${res.statusCode} from api.anthropic.com`);
              resolve(null);
            }
          } catch (e) {
            console.log(`[api] OAuth parse error: ${e.message}`);
            resolve(null);
          }
        });
      });
      req.on('error', (e) => { console.log(`[api] OAuth network error: ${e.message}`); resolve(null); });
      req.setTimeout(10000, () => { req.destroy(); console.log('[api] OAuth request timed out'); resolve(null); });
      req.end();
    });
  }

  /**
   * Fetch usage data, trying all available methods
   */
  async fetch() {
    // Try OAuth first (most reliable)
    let data = await this.fetchWithOAuth();
    if (data) {
      data.source = 'oauth';
      this._lastData = data;
      this._notify(data);
      return data;
    }

    // Then try session cookie
    data = await this.fetchWithSessionKey();
    if (data) {
      data.source = 'session-cookie';
      this._lastData = data;
      this._notify(data);
      return data;
    }

    // Fallback: return last known or empty
    const empty = this._emptyUsage();
    if (!this.sessionKey && !this.oauthToken && !this.apiKey) {
      this._lastError = { step: 'config', error: 'No credentials configured. Add a sessionKey, OAuth token, or API key.', time: new Date().toISOString() };
    }
    return this._lastData || empty;
  }

  /**
   * Start polling for usage data
   */
  start() {
    this.fetch(); // immediate first fetch
    this._timer = setInterval(() => this.fetch(), this.pollInterval);
    return this;
  }

  stop() {
    if (this._timer) {
      clearInterval(this._timer);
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
      try { listener(data); } catch (e) { console.error('[provider] listener error:', e); }
    }
  }

  _normalizeClaudeAiUsage(raw, orgName) {
    // claude.ai /api/organizations/{orgId}/usage returns:
    //   five_hour: { utilization, utilization_precise, resets_at }  — 5-hour session window
    //   seven_day: { utilization, utilization_precise, resets_at }  — weekly window
    //   limits: [{ kind, group, percent, severity, resets_at, percent_precise }]
    //   extra_usage: { is_enabled, ... }

    const session = raw.five_hour || {};
    const weekly = raw.seven_day || {};
    const limits = Array.isArray(raw.limits) ? raw.limits : [];

    const activeLimits = limits.filter(l => l.is_active !== false);
    const criticalLimit = activeLimits.find(l => l.severity === 'critical');
    const mostUrgent = criticalLimit || activeLimits[0] || null;

    const sessionPct = session.utilization_precise ?? session.utilization ?? 0;
    const weeklyPct = weekly.utilization_precise ?? weekly.utilization ?? 0;

    console.log(`[api] Usage: session ${sessionPct}%, weekly ${weeklyPct}%`);

    return {
      provider: 'claude.ai',
      organization: orgName || 'unknown',
      timestamp: new Date().toISOString(),
      plan: 'pro',
      session: {
        percentUsed: sessionPct,
        resetsAt: session.resets_at || null,
        label: '5-hour'
      },
      weekly: {
        percentUsed: weeklyPct,
        resetsAt: weekly.resets_at || null,
        label: '7-day'
      },
      limits: activeLimits.map(l => ({
        kind: l.kind,
        group: l.group,
        percent: l.percent_precise ?? l.percent ?? 0,
        severity: l.severity || 'normal',
        resetsAt: l.resets_at || null
      })),
      mostUrgent: mostUrgent ? {
        kind: mostUrgent.kind,
        percent: mostUrgent.percent_precise ?? mostUrgent.percent ?? 0,
        severity: mostUrgent.severity,
        resetsAt: mostUrgent.resets_at || null
      } : null,
      extraUsage: {
        enabled: raw.extra_usage?.is_enabled || false
      },
      // Legacy fields for backward compat with plugin
      usage: {
        messagesUsed: 0,
        messagesLimit: 0,
        messagesRemaining: 0,
        resetAt: session.resets_at || weekly.resets_at || null,
        percentUsed: sessionPct
      },
      raw
    };
  }

  _normalizeOAuthUsage(raw) {
    return {
      provider: 'anthropic-oauth',
      timestamp: new Date().toISOString(),
      plan: raw.plan || 'unknown',
      usage: {
        messagesUsed: raw.daily_usage ?? raw.messages_used ?? 0,
        messagesLimit: raw.daily_limit ?? raw.messages_limit ?? 0,
        messagesRemaining: (raw.daily_limit ?? 0) - (raw.daily_usage ?? 0),
        resetAt: raw.reset_at || null,
        percentUsed: raw.daily_limit
          ? Math.round((raw.daily_usage / raw.daily_limit) * 100)
          : 0
      },
      raw
    };
  }

  _emptyUsage() {
    return {
      provider: 'none',
      timestamp: new Date().toISOString(),
      plan: 'unknown',
      usage: {
        messagesUsed: 0,
        messagesLimit: 0,
        messagesRemaining: 0,
        resetAt: null,
        percentUsed: 0
      },
      source: 'none'
    };
  }
}
