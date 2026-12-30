/**
 * Local Sessions Provider
 *
 * Reads Claude Code CLI JSONL logs (~/.claude/projects/) and
 * Claude Desktop MS Store sandbox sessions (AppData/Local/Temp/claude/).
 * Properly extracts `record.message.usage` (with cache tokens) and deduplicates streaming chunks.
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

export class LocalSessionsProvider {
  constructor(config = {}) {
    this.customPaths = config.paths || [];
    this._sessions = new Map();
    this._files = new Map(); // path -> { size, mtimeMs, session }, so unchanged logs aren't re-read
    this._listeners = [];
    this._timer = null;
    this.pollInterval = config.pollInterval || 10000;
  }

  getSearchPaths() {
    const home = os.homedir();
    const paths = [
      path.join(home, '.claude', 'projects'),
      path.join(home, 'AppData', 'Local', 'Temp', 'claude'),
      path.join(home, 'AppData', 'Roaming', 'Claude'),
      ...this.customPaths
    ];
    return paths.filter(p => {
      try { return fs.existsSync(p); } catch { return false; }
    });
  }

  /** Session totals from one JSONL log, or null when it has no usage. */
  _parseLog(full, stat) {
    const raw = fs.readFileSync(full, 'utf-8').trim();
    if (!raw) return null;
    const lines = raw.split('\n');
    let totalTokensIn = 0;
    let totalTokensOut = 0;
    let totalCacheRead = 0;
    let totalCacheWrite = 0;
    let model = 'unknown';
    let lastTimestamp = null;
    const seenMessageIds = new Set();

    for (const line of lines) {
      try {
        const record = JSON.parse(line);
        const msg = record.message;
        const usage = msg?.usage || record.usage;
        if (usage) {
          // Deduplicate streaming snapshots of the same message ID
          const msgId = msg?.id;
          if (msgId && seenMessageIds.has(msgId)) continue;
          if (msgId) seenMessageIds.add(msgId);

          totalTokensIn += usage.input_tokens || 0;
          totalTokensOut += usage.output_tokens || 0;
          totalCacheRead += usage.cache_read_input_tokens || 0;
          totalCacheWrite += usage.cache_creation_input_tokens || 0;
        }
        if (msg?.model) model = msg.model;
        else if (record.model) model = record.model;
        if (record.timestamp) lastTimestamp = record.timestamp;
      } catch { /* skip malformed lines */ }
    }

    const total = totalTokensIn + totalTokensOut + totalCacheRead + totalCacheWrite;
    if (total > 0) {
      return {
        id: path.basename(full, '.jsonl'),
        source: 'claude-code',
        project: path.basename(path.dirname(full)),
        model,
        tokensIn: totalTokensIn,
        tokensOut: totalTokensOut,
        cacheRead: totalCacheRead,
        cacheWrite: totalCacheWrite,
        totalTokens: total,
        lastActivity: lastTimestamp || stat.mtime.toISOString(),
        file: full
      };
    }
    return null;
  }

  readClaudeCodeLogs(projectsDir) {
    const sessions = [];
    const seen = new Map();
    const walkJsonl = (dir, depth = 0) => {
      if (depth > 4) return;
      let entries;
      try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
      for (const entry of entries) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          walkJsonl(full, depth + 1);
        } else if (entry.name.endsWith('.jsonl')) {
          try {
            const stat = fs.statSync(full);
            let cached = this._files.get(full);
            if (!cached || cached.size !== stat.size || cached.mtimeMs !== stat.mtimeMs) {
              cached = { size: stat.size, mtimeMs: stat.mtimeMs, session: this._parseLog(full, stat) };
            }
            seen.set(full, cached);
            if (cached.session) sessions.push(cached.session);
          } catch { /* skip unreadable files */ }
        }
      }
    };

    try {
      if (fs.existsSync(projectsDir)) walkJsonl(projectsDir);
      this._files = seen; // forgets deleted logs
    } catch (e) {
      console.error('[local-sessions] Error reading Claude Code logs:', e.message);
    }
    return sessions;
  }

  readDesktopSessions(tempDir) {
    const sessions = [];
    try {
      const entries = fs.readdirSync(tempDir, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        if (entry.name.startsWith('C--') || entry.name === 's') continue;

        const sessionDir = path.join(tempDir, entry.name);
        try {
          const subDirs = fs.readdirSync(sessionDir, { withFileTypes: true });
          let conversationCount = 0;
          let lastActivity = null;

          for (const sub of subDirs) {
            if (sub.isDirectory()) {
              conversationCount++;
              const stat = fs.statSync(path.join(sessionDir, sub.name));
              if (!lastActivity || stat.mtime > lastActivity) lastActivity = stat.mtime;
            }
          }

          if (conversationCount > 0) {
            sessions.push({
              id: entry.name,
              source: 'claude-desktop',
              conversations: conversationCount,
              lastActivity: lastActivity?.toISOString() || new Date().toISOString(),
              status: 'detected'
            });
          }
        } catch { /* skip unreadable dirs */ }
      }
    } catch (e) {
      console.error('[local-sessions] Error reading Desktop sessions:', e.message);
    }
    return sessions;
  }

  scan() {
    const allSessions = [];
    const searchPaths = this.getSearchPaths();

    for (const searchPath of searchPaths) {
      const basename = path.basename(searchPath);
      if (basename === 'projects') {
        allSessions.push(...this.readClaudeCodeLogs(searchPath));
      } else if (basename === 'claude' && searchPath.includes('Temp')) {
        allSessions.push(...this.readDesktopSessions(searchPath));
      }
    }

    this._sessions.clear();
    for (const session of allSessions) {
      this._sessions.set(session.id, session);
    }

    const now = Date.now();
    const aggregate = {
      timestamp: new Date().toISOString(),
      totalSessions: allSessions.length,
      activeSessions: allSessions.filter(s =>
        s.lastActivity && (now - new Date(s.lastActivity).getTime()) < 300000
      ).length,
      sources: [...new Set(allSessions.map(s => s.source))],
      tokens: {
        totalIn: allSessions.reduce((sum, s) => sum + (s.tokensIn || 0), 0),
        totalOut: allSessions.reduce((sum, s) => sum + (s.tokensOut || 0), 0),
        cacheRead: allSessions.reduce((sum, s) => sum + (s.cacheRead || 0), 0),
        cacheWrite: allSessions.reduce((sum, s) => sum + (s.cacheWrite || 0), 0),
        total: allSessions.reduce((sum, s) => sum + (s.totalTokens || 0), 0)
      },
      sessions: allSessions.sort((a, b) => new Date(b.lastActivity) - new Date(a.lastActivity)),
      searchPaths
    };

    this._notify(aggregate);
    return aggregate;
  }

  start() {
    if (this._timer) return this;
    this.scan();
    this._timer = setInterval(() => this.scan(), this.pollInterval);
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
    return () => { this._listeners = this._listeners.filter(l => l !== callback); };
  }

  _notify(data) {
    for (const listener of this._listeners) {
      try { listener(data); } catch (e) { console.error('[local-sessions] listener error:', e); }
    }
  }
}
