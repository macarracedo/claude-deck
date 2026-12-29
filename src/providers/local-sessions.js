/**
 * Local Sessions Provider
 *
 * Reads Claude Desktop session data from local files.
 * Works with both Claude Code CLI (~/.claude/projects/) and
 * Claude Desktop MS Store (AppData/Local/Temp/claude/).
 *
 * Inspired by CodexBar's local log reading approach.
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

export class LocalSessionsProvider {
  constructor(config = {}) {
    this.customPaths = config.paths || [];
    this._sessions = new Map();
    this._listeners = [];
    this._timer = null;
    this.pollInterval = config.pollInterval || 5000;
  }

  /**
   * Get all known session data paths
   */
  getSearchPaths() {
    const home = os.homedir();
    const paths = [
      // Claude Code CLI logs (JSONL with token usage)
      path.join(home, '.claude', 'projects'),
      // Claude Desktop MS Store sandbox sessions
      path.join(home, 'AppData', 'Local', 'Temp', 'claude'),
      // Claude Desktop Electron (non-MS Store)
      path.join(home, 'AppData', 'Roaming', 'Claude'),
      // macOS paths (for cross-platform support)
      path.join(home, '.claude'),
      // Custom paths
      ...this.customPaths
    ];
    return paths.filter(p => {
      try { return fs.existsSync(p); } catch { return false; }
    });
  }

  /**
   * Read Claude Code JSONL log files for token usage
   */
  readClaudeCodeLogs(projectsDir) {
    const sessions = [];
    try {
      // Walk projects/**/*.jsonl
      const walkJsonl = (dir, depth = 0) => {
        if (depth > 4) return;
        const entries = fs.readdirSync(dir, { withFileTypes: true });
        for (const entry of entries) {
          const full = path.join(dir, entry.name);
          if (entry.isDirectory()) {
            walkJsonl(full, depth + 1);
          } else if (entry.name.endsWith('.jsonl')) {
            try {
              const lines = fs.readFileSync(full, 'utf-8').trim().split('\n');
              let totalTokensIn = 0;
              let totalTokensOut = 0;
              let model = 'unknown';
              let lastTimestamp = null;

              for (const line of lines) {
                try {
                  const record = JSON.parse(line);
                  if (record.usage) {
                    totalTokensIn += record.usage.input_tokens || 0;
                    totalTokensOut += record.usage.output_tokens || 0;
                  }
                  if (record.model) model = record.model;
                  if (record.timestamp) lastTimestamp = record.timestamp;
                } catch { /* skip malformed lines */ }
              }

              if (totalTokensIn > 0 || totalTokensOut > 0) {
                sessions.push({
                  id: path.basename(full, '.jsonl'),
                  source: 'claude-code',
                  project: path.basename(path.dirname(full)),
                  model,
                  tokensIn: totalTokensIn,
                  tokensOut: totalTokensOut,
                  totalTokens: totalTokensIn + totalTokensOut,
                  lastActivity: lastTimestamp || fs.statSync(full).mtime.toISOString(),
                  file: full
                });
              }
            } catch { /* skip unreadable files */ }
          }
        }
      };

      if (fs.existsSync(projectsDir)) {
        walkJsonl(projectsDir);
      }
    } catch (e) {
      console.error('[local-sessions] Error reading Claude Code logs:', e.message);
    }
    return sessions;
  }

  /**
   * Read Claude Desktop sandbox sessions (MS Store version)
   */
  readDesktopSessions(tempDir) {
    const sessions = [];
    try {
      const entries = fs.readdirSync(tempDir, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        // Skip sandbox-status directories
        if (entry.name.startsWith('C--')) continue;
        // Skip 's' directory (scratchpad/venv)
        if (entry.name === 's') continue;

        const sessionDir = path.join(tempDir, entry.name);
        try {
          const subDirs = fs.readdirSync(sessionDir, { withFileTypes: true });
          let conversationCount = 0;
          let lastActivity = null;

          for (const sub of subDirs) {
            if (sub.isDirectory()) {
              conversationCount++;
              const stat = fs.statSync(path.join(sessionDir, sub.name));
              if (!lastActivity || stat.mtime > lastActivity) {
                lastActivity = stat.mtime;
              }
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

  /**
   * Scan all paths and aggregate session data
   */
  scan() {
    const allSessions = [];
    const searchPaths = this.getSearchPaths();

    for (const searchPath of searchPaths) {
      const basename = path.basename(searchPath);

      if (basename === 'projects') {
        // Claude Code JSONL logs
        allSessions.push(...this.readClaudeCodeLogs(searchPath));
      } else if (basename === 'claude' && searchPath.includes('Temp')) {
        // Claude Desktop sandbox sessions
        allSessions.push(...this.readDesktopSessions(searchPath));
      }
    }

    // Update sessions map
    this._sessions.clear();
    for (const session of allSessions) {
      this._sessions.set(session.id, session);
    }

    // Calculate aggregates
    const aggregate = {
      timestamp: new Date().toISOString(),
      totalSessions: allSessions.length,
      activeSessions: allSessions.filter(s =>
        s.lastActivity && (Date.now() - new Date(s.lastActivity).getTime()) < 300000
      ).length,
      sources: [...new Set(allSessions.map(s => s.source))],
      tokens: {
        totalIn: allSessions.reduce((sum, s) => sum + (s.tokensIn || 0), 0),
        totalOut: allSessions.reduce((sum, s) => sum + (s.tokensOut || 0), 0),
        total: allSessions.reduce((sum, s) => sum + (s.totalTokens || 0), 0)
      },
      sessions: allSessions,
      searchPaths
    };

    this._notify(aggregate);
    return aggregate;
  }

  start() {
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
