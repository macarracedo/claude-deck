/**
 * Multi-Provider CodexBar-style Settings & Live Dashboard Web UI
 * Served at http://127.0.0.1:17824/settings
 */

export function getSettingsHTML() {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Claude Deck — Multi-Provider Dashboard</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif;
      background: #0d0e1a;
      color: #e4e6f0;
      min-height: 100vh;
      padding: 2rem 1.25rem;
    }
    .container { max-width: 820px; margin: 0 auto; }
    header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 1.5rem;
      gap: 1rem;
      flex-wrap: wrap;
    }
    h1 { font-size: 1.5rem; color: #fff; display: flex; align-items: center; gap: 0.6rem; }
    .badge {
      font-size: 0.7rem; padding: 0.2rem 0.55rem; border-radius: 999px;
      background: #1f2240; color: #9ea4c8; font-weight: 600;
    }
    .badge-ok { background: #123c28; color: #4ade80; }
    .badge-warn { background: #423012; color: #fbbf24; }
    .badge-err { background: #45161b; color: #f87171; }
    .subtitle { color: #8b90ad; font-size: 0.88rem; margin-top: 0.2rem; }

    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(340px, 1fr));
      gap: 1rem;
      margin-bottom: 1.25rem;
    }
    .card {
      background: #16182b;
      border: 1px solid #262947;
      border-radius: 14px;
      padding: 1.25rem;
      margin-bottom: 1.25rem;
    }
    .grid .card { margin-bottom: 0; }
    .card-header {
      display: flex; justify-content: space-between; align-items: center;
      margin-bottom: 1rem;
    }
    .card-title { font-size: 1.05rem; font-weight: 700; display: flex; align-items: center; gap: 0.5rem; }
    .dot { width: 9px; height: 9px; border-radius: 50%; display: inline-block; }

    .metric { margin-bottom: 0.9rem; }
    .metric:last-child { margin-bottom: 0; }
    .metric-top {
      display: flex; justify-content: space-between; align-items: baseline;
      font-size: 0.84rem; margin-bottom: 0.35rem;
    }
    .metric-label { color: #a7acc7; }
    .metric-val { font-weight: 700; font-variant-numeric: tabular-nums; }
    .bar {
      height: 10px; background: #232642; border-radius: 6px; overflow: hidden;
    }
    .bar-fill {
      height: 100%; border-radius: 6px; transition: width 0.4s ease;
    }
    .meta {
      display: flex; justify-content: space-between; gap: 0.5rem;
      font-size: 0.74rem; color: #7a809e; margin-top: 0.25rem;
    }
    .divider { border: 0; border-top: 1px solid #232642; margin: 0.85rem 0; }
    .kv {
      display: flex; justify-content: space-between; font-size: 0.8rem;
      padding: 0.2rem 0; color: #a7acc7;
    }
    .kv strong { color: #e4e6f0; font-weight: 600; }
    .err-box {
      background: #2f1419; border: 1px solid #5c222a; color: #fca5a5;
      border-radius: 8px; padding: 0.6rem 0.75rem; font-size: 0.78rem; margin-top: 0.6rem;
    }

    h2 { font-size: 1.05rem; color: #fff; margin-bottom: 0.8rem; }
    .field { margin-bottom: 0.95rem; }
    .field label { display: block; color: #a7acc7; font-size: 0.82rem; margin-bottom: 0.35rem; }
    .field input[type="text"], .field input[type="password"] {
      width: 100%; padding: 0.55rem 0.75rem;
      background: #0d0e1a; border: 1px solid #303457; border-radius: 8px;
      color: #e4e6f0; font-family: 'Cascadia Code', monospace; font-size: 0.82rem;
    }
    .field input:focus { outline: none; border-color: #e94560; }
    .hint { color: #6f7594; font-size: 0.74rem; margin-top: 0.28rem; }
    .checkbox-row {
      display: flex; align-items: center; gap: 0.55rem; font-size: 0.84rem;
      color: #c8cce0; margin-bottom: 0.9rem; cursor: pointer;
    }
    .btn-row { display: flex; gap: 0.65rem; flex-wrap: wrap; }
    button {
      padding: 0.55rem 1.05rem; border-radius: 8px; border: none;
      font-size: 0.86rem; font-weight: 600; cursor: pointer; transition: 0.15s;
    }
    .btn-primary { background: #e94560; color: #fff; }
    .btn-primary:hover { background: #d63b55; }
    .btn-secondary { background: #232642; color: #e4e6f0; }
    .btn-secondary:hover { background: #2f3357; }

    .toast {
      position: fixed; bottom: 1.5rem; right: 1.5rem;
      padding: 0.75rem 1.1rem; border-radius: 10px;
      font-size: 0.85rem; display: none; z-index: 20;
    }
    .toast.success { display: block; background: #144d30; color: #bbf7d0; border: 1px solid #22c55e55; }
    .toast.error { display: block; background: #5c191e; color: #fecaca; border: 1px solid #ef444455; }
  </style>
</head>
<body>
  <div class="container">
    <header>
      <div>
        <h1>Claude Deck <span class="badge">v0.3.1</span></h1>
        <p class="subtitle">Multi-provider AI quota bar for Ulanzi D200X — Claude &amp; Antigravity CLI</p>
      </div>
      <div class="btn-row">
        <button class="btn-secondary" onclick="refreshAll()">↻ Refresh All</button>
      </div>
    </header>

    <div class="grid" id="providers-grid">
      <div class="card"><div class="meta">Loading providers...</div></div>
    </div>

    <div class="card">
      <h2>Claude Credentials</h2>
      <label class="checkbox-row">
        <input type="checkbox" id="in-auto-claude" checked>
        Auto-read Claude Code CLI credentials (<code>~/.claude/.credentials.json</code>) — recommended, no Cloudflare blocks
      </label>
      <div class="field">
        <label>Session Key Override (fallback from claude.ai cookies)</label>
        <input type="password" id="in-session" placeholder="sk-ant-sid02-...">
        <p class="hint">Only needed if Claude Code CLI OAuth is not available.</p>
      </div>
      <div class="field">
        <label>OAuth Token Override (optional)</label>
        <input type="password" id="in-oauth" placeholder="Leave empty to auto-read from Claude CLI">
      </div>
      <h2 style="margin-top:1.1rem">Antigravity CLI</h2>
      <label class="checkbox-row">
        <input type="checkbox" id="in-agy-enabled" checked>
        Enable Antigravity CLI (<code>agy usage --json</code>)
      </label>
      <div class="field">
        <label>Binary Path Override (optional)</label>
        <input type="text" id="in-agy-bin" placeholder="Auto-detect agy on PATH / %LOCALAPPDATA%\\agy\\bin\\agy.exe">
      </div>
      <div class="btn-row">
        <button class="btn-primary" onclick="saveConfig()">Save &amp; Refresh</button>
      </div>
    </div>
  </div>

  <div class="toast" id="toast"></div>

  <script>
    const BASE = window.location.origin;

    function barColor(pct) {
      if (pct >= 90) return '#f87171';
      if (pct >= 75) return '#fbbf24';
      return '#4ade80';
    }

    function fmtReset(iso) {
      if (!iso) return '—';
      const diff = new Date(iso).getTime() - Date.now();
      if (diff <= 0) return 'now';
      const mins = Math.floor(diff / 60000);
      if (mins < 60) return mins + 'm';
      const hrs = Math.floor(mins / 60);
      if (hrs < 24) return hrs + 'h ' + (mins % 60) + 'm';
      const days = Math.floor(hrs / 24);
      return days + 'd ' + (hrs % 24) + 'h';
    }

    function fmtNum(n) {
      if (!n) return '0';
      if (n >= 1e6) return (n / 1e6).toFixed(2) + 'M';
      if (n >= 1e3) return (n / 1e3).toFixed(1) + 'k';
      return String(n);
    }

    function esc(s) {
      return String(s || '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    }

    function renderProviderCard(p) {
      const ok = p.status === 'connected';
      const badgeCls = ok ? 'badge-ok' : (p.status === 'disabled' ? '' : 'badge-err');
      const dotColor = ok ? p.color : '#64748b';
      let body = '';

      if (p.session) {
        const pct = Number(p.session.percentUsed || 0);
        body += \`
          <div class="metric">
            <div class="metric-top">
              <span class="metric-label">5h Session</span>
              <span class="metric-val" style="color:\${barColor(pct)}">\${pct.toFixed(1)}% used</span>
            </div>
            <div class="bar"><div class="bar-fill" style="width:\${Math.min(pct,100)}%;background:\${barColor(pct)}"></div></div>
            <div class="meta"><span>\${(100-pct).toFixed(1)}% left</span><span>resets in \${fmtReset(p.session.resetsAt)}</span></div>
          </div>\`;
      }

      if (p.weekly) {
        const pct = Number(p.weekly.percentUsed || 0);
        body += \`
          <div class="metric">
            <div class="metric-top">
              <span class="metric-label">Weekly (7d)</span>
              <span class="metric-val" style="color:\${barColor(pct)}">\${pct.toFixed(1)}% used</span>
            </div>
            <div class="bar"><div class="bar-fill" style="width:\${Math.min(pct,100)}%;background:\${barColor(pct)}"></div></div>
            <div class="meta"><span>\${(100-pct).toFixed(1)}% left</span><span>resets in \${fmtReset(p.weekly.resetsAt)}</span></div>
          </div>\`;
      }

      if (p.extraUsage?.enabled) {
        const ep = Number(p.extraUsage.percentUsed || 0);
        body += \`
          <div class="metric">
            <div class="metric-top">
              <span class="metric-label">Extra Usage</span>
              <span class="metric-val">\${p.extraUsage.used.toFixed(2)} / \${p.extraUsage.limit.toFixed(2)} \${esc(p.extraUsage.currency)}</span>
            </div>
            <div class="bar"><div class="bar-fill" style="width:\${Math.min(ep,100)}%;background:#a78bfa"></div></div>
          </div>\`;
      }

      body += '<hr class="divider">';
      body += \`<div class="kv"><span>Source</span><strong>\${esc(p.source || 'none')}</strong></div>\`;
      body += \`<div class="kv"><span>Plan / Group</span><strong>\${esc(p.plan || '—')}</strong></div>\`;
      if (p.sessions) {
        body += \`<div class="kv"><span>Sessions</span><strong>\${p.sessions.active || 0} active / \${p.sessions.total || 0} total</strong></div>\`;
        if (p.sessions.tokensTotal) {
          body += \`<div class="kv"><span>Local Tokens</span><strong>\${fmtNum(p.sessions.tokensTotal)}</strong></div>\`;
        }
      }

      if (p.error?.error) {
        body += \`<div class="err-box">\${esc(p.error.error)}</div>\`;
      }

      return \`
        <div class="card">
          <div class="card-header">
            <div class="card-title"><span class="dot" style="background:\${dotColor}"></span>\${esc(p.name)}</div>
            <span class="badge \${badgeCls}">\${esc(p.status)}</span>
          </div>
          \${body}
        </div>\`;
    }

    async function loadAll() {
      try {
        const [provData, cfg] = await Promise.all([
          fetch(BASE + '/api/providers').then(r => r.json()),
          fetch(BASE + '/api/config').then(r => r.json())
        ]);
        const grid = document.getElementById('providers-grid');
        grid.innerHTML = (provData.providers || []).map(renderProviderCard).join('');

        document.getElementById('in-auto-claude').checked = cfg.providers?.autoReadClaudeCredentials !== false;
        document.getElementById('in-session').placeholder = cfg.providers?.hasSessionKey ? '•••••• (configured)' : 'sk-ant-sid02-...';
        document.getElementById('in-oauth').placeholder = cfg.providers?.hasOAuthToken ? '•••••• (configured)' : 'Leave empty to auto-read from Claude CLI';
        document.getElementById('in-agy-enabled').checked = cfg.providers?.antigravity?.enabled !== false;
        if (cfg.providers?.antigravity?.binaryPath) {
          document.getElementById('in-agy-bin').value = cfg.providers.antigravity.binaryPath;
        }
      } catch (e) {
        document.getElementById('providers-grid').innerHTML = '<div class="card"><div class="err-box">Bridge error: ' + esc(e.message) + '</div></div>';
      }
    }

    async function saveConfig() {
      const body = {
        providers: {
          autoReadClaudeCredentials: document.getElementById('in-auto-claude').checked,
          antigravity: {
            enabled: document.getElementById('in-agy-enabled').checked,
            binaryPath: document.getElementById('in-agy-bin').value.trim() || null
          }
        }
      };
      const session = document.getElementById('in-session').value.trim();
      const oauth = document.getElementById('in-oauth').value.trim();
      if (session) body.providers.sessionKey = session;
      if (oauth) body.providers.oauthToken = oauth;

      try {
        const res = await fetch(BASE + '/api/config', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body)
        });
        const data = await res.json();
        if (data.saved) {
          document.getElementById('in-session').value = '';
          document.getElementById('in-oauth').value = '';
          showToast('Saved & refreshed all providers!', 'success');
          loadAll();
        } else {
          showToast('Failed to save config', 'error');
        }
      } catch (e) {
        showToast('Error: ' + e.message, 'error');
      }
    }

    async function refreshAll() {
      try {
        await fetch(BASE + '/api/action', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'refresh' })
        });
        await loadAll();
        showToast('Refreshed all providers', 'success');
      } catch (e) {
        showToast('Refresh failed: ' + e.message, 'error');
      }
    }

    function showToast(msg, type) {
      const t = document.getElementById('toast');
      t.textContent = msg;
      t.className = 'toast ' + type;
      setTimeout(() => { t.className = 'toast'; }, 3500);
    }

    loadAll();
    setInterval(loadAll, 15000);
  </script>
</body>
</html>`;
}
