/**
 * Antigravity CLI (`agy`) Usage Provider
 *
 * Uses the official `agy usage --json` subcommand to fetch live quota limits
 * and `agy conversations list --limit 0` for local conversation status.
 */

import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

function toSeverity(pctUsed) {
  if (pctUsed >= 90) return 'critical';
  if (pctUsed >= 75) return 'warning';
  return 'normal';
}

function runCommand(bin, args, timeoutMs = 15000) {
  return new Promise((resolve) => {
    execFile(bin, args, { timeout: timeoutMs, windowsHide: true, maxBuffer: 2 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) {
        resolve({ ok: false, error: stderr?.trim() || err.message });
      } else {
        resolve({ ok: true, stdout: stdout || '', stderr: stderr || '' });
      }
    });
  });
}

function resolveAgyBinary(customPath) {
  if (customPath && fs.existsSync(customPath)) return customPath;
  if (os.platform() === 'win32') {
    const candidates = [
      path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'agy', 'bin', 'agy.exe'),
      path.join(os.homedir(), '.gemini', 'antigravity-cli', 'bin', 'agy.exe')
    ];
    for (const c of candidates) {
      if (fs.existsSync(c)) return c;
    }
  } else {
    const candidates = [
      path.join(os.homedir(), '.local', 'bin', 'agy'),
      '/usr/local/bin/agy',
      '/opt/homebrew/bin/agy'
    ];
    for (const c of candidates) {
      if (fs.existsSync(c)) return c;
    }
  }
  return 'agy';
}

function parseConversationsOutput(stdout) {
  const lines = stdout.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const sessions = [];
  for (const line of lines) {
    // Skip header / summary lines
    if (line.startsWith('Saved conversations:') || line.startsWith('ID ')) continue;
    // Expected columns: <id>  <size>  <YYYY-MM-DD HH:MM>  <status>  <title>
    const m = line.match(/^([0-9a-f-]{8,})\s+(\S+\s+\S+)\s+(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2})\s+(\S+)\s*(.*)$/i);
    if (m) {
      sessions.push({
        id: m[1],
        source: 'antigravity-cli',
        size: m[2],
        lastActivity: m[3].replace(' ', 'T'),
        status: m[4].toLowerCase(),
        title: m[5] || ''
      });
    }
  }
  return sessions;
}

export class AntigravityProvider {
  constructor(config = {}) {
    this.enabled = config.enabled !== false;
    this.binaryPath = config.binaryPath || null;
    this.pollInterval = config.pollInterval || 60000;
    this._timer = null;
    this._lastData = null;
    this._lastError = null;
    this._listeners = [];
  }

  getBinary() {
    return resolveAgyBinary(this.binaryPath);
  }

  isAvailable() {
    const bin = this.getBinary();
    if (path.isAbsolute(bin)) return fs.existsSync(bin);
    return true; // rely on PATH check at runtime
  }

  async fetch() {
    if (!this.enabled) {
      return this._emptyData('disabled', 'Antigravity CLI provider disabled');
    }

    const bin = this.getBinary();
    const [usageRes, convRes] = await Promise.all([
      runCommand(bin, ['usage', '--json'], 20000),
      runCommand(bin, ['conversations', 'list', '--limit', '0'], 10000)
    ]);

    if (!usageRes.ok) {
      this._lastError = {
        step: 'agy-usage',
        error: `agy usage failed: ${usageRes.error}`,
        time: new Date().toISOString()
      };
      console.log(`[antigravity] ${this._lastError.error}`);
      if (this._lastData) {
        return { ...this._lastData, stale: true, error: this._lastError };
      }
      return this._emptyData('error', this._lastError.error);
    }

    let parsed;
    try {
      parsed = JSON.parse(usageRes.stdout);
    } catch (e) {
      this._lastError = {
        step: 'agy-parse',
        error: `Could not parse agy usage JSON: ${e.message}`,
        time: new Date().toISOString()
      };
      return this._lastData ? { ...this._lastData, stale: true, error: this._lastError } : this._emptyData('error', this._lastError.error);
    }

    const groups = parsed?.command?.data?.groups || [];
    const limits = [];
    for (const g of groups) {
      for (const b of g.buckets || []) {
        const remainingFrac = typeof b.remaining_fraction === 'number'
          ? Math.max(0, Math.min(1, b.remaining_fraction))
          : null;
        const pctRemaining = remainingFrac !== null ? remainingFrac * 100 : 0;
        const pctUsed = remainingFrac !== null ? (1 - remainingFrac) * 100 : 0;
        limits.push({
          id: b.id || `${g.name}-${b.window}`.toLowerCase().replace(/\s+/g, '-'),
          kind: b.window === 'weekly' ? 'weekly_all' : (b.window || 'quota'),
          group: g.name || 'Antigravity',
          label: `${g.name || 'AGY'} (${b.window || 'limit'})`,
          window: b.window || 'weekly',
          description: b.description || g.description || '',
          percent: pctUsed,
          percentRemaining: pctRemaining,
          severity: toSeverity(pctUsed),
          resetsAt: b.reset_time || null
        });
      }
    }

    const sessionBucket = limits.find(l => l.window === '5h' || l.window === 'session' || l.id.includes('5h') || l.id.includes('session')) || null;
    const weeklyBucket = limits.find(l => l.window === 'weekly' || l.id.includes('weekly')) || limits[0] || null;
    const mostUrgent = limits.length > 0
      ? [...limits].sort((a, b) => b.percent - a.percent)[0]
      : null;

    const sessions = convRes.ok ? parseConversationsOutput(convRes.stdout) : [];
    const activeSessions = sessions.filter(s => s.status === 'active').length;

    this._lastError = null;
    const data = {
      id: 'antigravity',
      name: 'Antigravity CLI',
      shortName: 'AGY',
      color: '#4fc3f7',
      status: 'connected',
      provider: 'antigravity-cli',
      source: 'agy-usage-cli',
      binary: bin,
      timestamp: new Date().toISOString(),
      plan: groups[0]?.name || 'Antigravity',
      session: sessionBucket ? {
        percentUsed: sessionBucket.percent,
        percentRemaining: sessionBucket.percentRemaining,
        resetsAt: sessionBucket.resetsAt,
        label: '5h',
        severity: sessionBucket.severity
      } : null,
      weekly: weeklyBucket ? {
        percentUsed: weeklyBucket.percent,
        percentRemaining: weeklyBucket.percentRemaining,
        resetsAt: weeklyBucket.resetsAt,
        label: '7d',
        severity: weeklyBucket.severity
      } : null,
      limits,
      mostUrgent,
      extraUsage: { enabled: false },
      sessions: {
        total: sessions.length,
        active: activeSessions,
        items: sessions
      },
      usage: {
        percentUsed: (sessionBucket || weeklyBucket)?.percent ?? 0,
        percentRemaining: (sessionBucket || weeklyBucket)?.percentRemaining ?? 0,
        resetAt: (sessionBucket || weeklyBucket)?.resetsAt ?? null
      },
      error: null
    };

    this._lastData = data;
    this._notify(data);
    return data;
  }

  getLastData() {
    return this._lastData;
  }

  start() {
    if (!this.enabled || this._timer) return this;
    this.fetch();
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
      try { listener(data); } catch (e) { console.error('[antigravity] listener error:', e); }
    }
  }

  _emptyData(status, errorMsg) {
    return {
      id: 'antigravity',
      name: 'Antigravity CLI',
      shortName: 'AGY',
      color: '#4fc3f7',
      status,
      provider: 'antigravity-cli',
      source: 'none',
      binary: this.getBinary(),
      timestamp: new Date().toISOString(),
      plan: 'unknown',
      session: null,
      weekly: null,
      limits: [],
      mostUrgent: null,
      extraUsage: { enabled: false },
      sessions: { total: 0, active: 0, items: [] },
      usage: { percentUsed: 0, percentRemaining: 0, resetAt: null },
      error: errorMsg ? { step: 'antigravity', error: errorMsg, time: new Date().toISOString() } : null
    };
  }
}
