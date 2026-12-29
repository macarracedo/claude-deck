/**
 * Settings Web UI
 *
 * Serves a simple HTML page at /settings where users can:
 * - View current credential status
 * - Paste new sessionKey / oauthToken / apiKey
 * - Test the connection immediately
 * - See usage data live
 */

export function getSettingsHTML() {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Claude Deck Settings</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif;
      background: #0f0f1a;
      color: #e0e0e0;
      min-height: 100vh;
      padding: 2rem;
    }
    .container { max-width: 640px; margin: 0 auto; }
    h1 {
      font-size: 1.5rem;
      color: #e94560;
      margin-bottom: 0.5rem;
      display: flex;
      align-items: center;
      gap: 0.5rem;
    }
    .subtitle { color: #888; font-size: 0.9rem; margin-bottom: 2rem; }
    .card {
      background: #1a1a2e;
      border: 1px solid #2a2a4a;
      border-radius: 12px;
      padding: 1.5rem;
      margin-bottom: 1.5rem;
    }
    .card h2 {
      font-size: 1.1rem;
      color: #e94560;
      margin-bottom: 1rem;
    }
    .status-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 0.5rem 0;
      border-bottom: 1px solid #2a2a4a;
    }
    .status-row:last-child { border-bottom: none; }
    .status-label { color: #aaa; }
    .status-value { font-weight: 600; }
    .status-ok { color: #4caf50; }
    .status-warn { color: #ff9800; }
    .status-off { color: #666; }

    .field { margin-bottom: 1rem; }
    .field label {
      display: block;
      color: #aaa;
      font-size: 0.85rem;
      margin-bottom: 0.4rem;
    }
    .field input {
      width: 100%;
      padding: 0.6rem 0.8rem;
      background: #0f0f1a;
      border: 1px solid #3a3a5a;
      border-radius: 8px;
      color: #e0e0e0;
      font-family: 'Cascadia Code', 'Fira Code', monospace;
      font-size: 0.85rem;
    }
    .field input:focus {
      outline: none;
      border-color: #e94560;
    }
    .field input::placeholder { color: #555; }
    .field .hint {
      color: #666;
      font-size: 0.75rem;
      margin-top: 0.3rem;
    }
    .recommended {
      display: inline-block;
      background: #e9456020;
      color: #e94560;
      font-size: 0.7rem;
      padding: 0.15rem 0.5rem;
      border-radius: 4px;
      margin-left: 0.5rem;
      font-weight: 600;
    }

    .btn-row { display: flex; gap: 0.75rem; margin-top: 1rem; }
    button {
      padding: 0.6rem 1.2rem;
      border-radius: 8px;
      border: none;
      font-size: 0.9rem;
      cursor: pointer;
      font-weight: 500;
      transition: all 0.2s;
    }
    .btn-primary {
      background: #e94560;
      color: white;
    }
    .btn-primary:hover { background: #d63b55; }
    .btn-secondary {
      background: #2a2a4a;
      color: #e0e0e0;
    }
    .btn-secondary:hover { background: #3a3a5a; }
    .btn-primary:disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }

    .toast {
      position: fixed;
      bottom: 2rem;
      right: 2rem;
      padding: 0.8rem 1.2rem;
      border-radius: 8px;
      font-size: 0.9rem;
      display: none;
      z-index: 10;
    }
    .toast.success { background: #1b5e20; color: #c8e6c9; display: block; }
    .toast.error { background: #b71c1c; color: #ffcdd2; display: block; }

    .usage-bar {
      height: 8px;
      background: #2a2a4a;
      border-radius: 4px;
      overflow: hidden;
      margin: 0.5rem 0;
    }
    .usage-bar-fill {
      height: 100%;
      border-radius: 4px;
      transition: width 0.5s ease;
    }

    .instructions {
      background: #12122a;
      border: 1px solid #2a2a4a;
      border-radius: 8px;
      padding: 1rem;
      margin-top: 0.75rem;
    }
    .instructions summary {
      cursor: pointer;
      color: #e94560;
      font-size: 0.85rem;
      font-weight: 500;
    }
    .instructions ol {
      margin-top: 0.75rem;
      padding-left: 1.2rem;
      color: #bbb;
      font-size: 0.85rem;
      line-height: 1.6;
    }
    .instructions code {
      background: #1a1a2e;
      padding: 0.15rem 0.4rem;
      border-radius: 4px;
      font-size: 0.8rem;
      color: #e94560;
    }
    .instructions kbd {
      background: #2a2a4a;
      padding: 0.1rem 0.4rem;
      border-radius: 3px;
      font-size: 0.8rem;
      border: 1px solid #3a3a5a;
    }
  </style>
</head>
<body>
  <div class="container">
    <h1>Claude Deck Settings</h1>
    <p class="subtitle">Configure your Ulanzi D200X Claude dashboard</p>

    <!-- Status Card -->
    <div class="card" id="status-card">
      <h2>Connection Status</h2>
      <div class="status-row">
        <span class="status-label">Bridge Server</span>
        <span class="status-value status-ok" id="st-bridge">Connected</span>
      </div>
      <div class="status-row">
        <span class="status-label">Data Source</span>
        <span class="status-value" id="st-source">-</span>
      </div>
      <div class="status-row" id="st-error-row" style="display:none">
        <span class="status-label">Error</span>
        <span class="status-value status-warn" id="st-error" style="font-size:0.8rem;max-width:65%;text-align:right">-</span>
      </div>
      <div class="status-row">
        <span class="status-label">Plan</span>
        <span class="status-value" id="st-plan">-</span>
      </div>
      <div class="status-row">
        <span class="status-label">Session (5h)</span>
        <span class="status-value" id="st-session">-</span>
      </div>
      <div class="usage-bar"><div class="usage-bar-fill" id="st-session-bar"></div></div>
      <div class="status-row">
        <span class="status-label">Weekly (7d)</span>
        <span class="status-value" id="st-weekly">-</span>
      </div>
      <div class="usage-bar"><div class="usage-bar-fill" id="st-weekly-bar"></div></div>
      <div class="status-row">
        <span class="status-label">Session resets</span>
        <span class="status-value" id="st-session-reset">-</span>
      </div>
      <div class="status-row">
        <span class="status-label">Weekly resets</span>
        <span class="status-value" id="st-weekly-reset">-</span>
      </div>
      <div class="status-row">
        <span class="status-label">Status</span>
        <span class="status-value" id="st-severity">-</span>
      </div>
    </div>

    <!-- Credentials Card -->
    <div class="card">
      <h2>Credentials</h2>
      <p style="color:#888;font-size:0.85rem;margin-bottom:1rem">
        You only need <strong>one</strong> of these. The session key is the easiest to get.
      </p>

      <div class="field">
        <label>Session Key <span class="recommended">RECOMMENDED</span></label>
        <input type="password" id="in-session" placeholder="sk-ant-sid01-...">
        <p class="hint">From claude.ai browser cookies. Lasts several weeks.</p>
        <details class="instructions">
          <summary>How to get it (step by step)</summary>
          <ol>
            <li>Open <a href="https://claude.ai" target="_blank" style="color:#e94560">claude.ai</a> in Chrome and log in</li>
            <li>Press <kbd>F12</kbd> to open DevTools</li>
            <li>Click the <strong>Application</strong> tab at the top</li>
            <li>In the left sidebar, expand <strong>Cookies</strong> and click <code>https://claude.ai</code></li>
            <li>Find the row named <code>sessionKey</code> in the table</li>
            <li>Double-click its <strong>Value</strong> column to select it</li>
            <li>Copy (<kbd>Ctrl</kbd>+<kbd>C</kbd>) and paste it here</li>
          </ol>
        </details>
      </div>

      <div class="field">
        <label>OAuth Token</label>
        <input type="password" id="in-oauth" placeholder="oauth-token-...">
        <p class="hint">From Claude Code CLI. Auto-refreshes with <code>claude auth login</code>.</p>
        <details class="instructions">
          <summary>How to get it (step by step)</summary>
          <ol>
            <li>Install Claude Code CLI if you haven't: <code>npm install -g @anthropic-ai/claude-code</code></li>
            <li>Run <code>claude auth login</code> in your terminal — a browser window will open</li>
            <li>Authorize the app in the browser and return to your terminal</li>
            <li>Run <code>claude auth status</code> to verify the login worked</li>
            <li>The OAuth token is stored at <code>%APPDATA%\\claude\\credentials.json</code> (Windows) or <code>~/.config/claude/credentials.json</code> (Linux/Mac)</li>
            <li>Open that file and copy the <code>oauth_token</code> value</li>
            <li>Paste it here</li>
          </ol>
          <p style="margin-top:0.5rem;color:#888;font-size:0.8rem">
            <strong>Tip:</strong> You can also run this in PowerShell to see the token:<br>
            <code style="display:block;margin-top:0.3rem">Get-Content "$env:APPDATA\\claude\\credentials.json" | ConvertFrom-Json | Select-Object -ExpandProperty oauth_token</code>
          </p>
        </details>
      </div>

      <div class="field">
        <label>API Key</label>
        <input type="password" id="in-apikey" placeholder="sk-ant-api03-...">
        <p class="hint">From <a href="https://console.anthropic.com/settings/keys" target="_blank" style="color:#e94560">console.anthropic.com</a>. Never expires, but only tracks API usage (not claude.ai).</p>
      </div>

      <div class="btn-row">
        <button class="btn-primary" onclick="saveCredentials()">Save & Test</button>
        <button class="btn-secondary" onclick="testConnection()">Test Only</button>
      </div>
    </div>

    <!-- Help Card -->
    <div class="card">
      <h2>Which credential should I use?</h2>
      <table style="width:100%;font-size:0.85rem;color:#bbb;border-collapse:collapse">
        <thead>
          <tr style="border-bottom:1px solid #2a2a4a">
            <th style="text-align:left;padding:0.5rem 0;color:#aaa">Method</th>
            <th style="text-align:left;padding:0.5rem 0;color:#aaa">Tracks</th>
            <th style="text-align:left;padding:0.5rem 0;color:#aaa">Expires</th>
            <th style="text-align:left;padding:0.5rem 0;color:#aaa">Setup</th>
          </tr>
        </thead>
        <tbody>
          <tr style="border-bottom:1px solid #1a1a2e">
            <td style="padding:0.4rem 0"><strong style="color:#e0e0e0">Session Key</strong></td>
            <td style="padding:0.4rem 0">claude.ai usage</td>
            <td style="padding:0.4rem 0">Weeks</td>
            <td style="padding:0.4rem 0">Copy from browser</td>
          </tr>
          <tr style="border-bottom:1px solid #1a1a2e">
            <td style="padding:0.4rem 0"><strong style="color:#e0e0e0">OAuth Token</strong></td>
            <td style="padding:0.4rem 0">claude.ai usage</td>
            <td style="padding:0.4rem 0">Hours-days</td>
            <td style="padding:0.4rem 0">Claude Code CLI</td>
          </tr>
          <tr>
            <td style="padding:0.4rem 0"><strong style="color:#e0e0e0">API Key</strong></td>
            <td style="padding:0.4rem 0">API usage only</td>
            <td style="padding:0.4rem 0">Never</td>
            <td style="padding:0.4rem 0">console.anthropic.com</td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>

  <div class="toast" id="toast"></div>

  <script>
    const BASE = window.location.origin;

    // Load current state on page open
    async function loadStatus() {
      try {
        const [health, tokens, config] = await Promise.all([
          fetch(BASE + '/api/health').then(r => r.json()),
          fetch(BASE + '/api/tokens').then(r => r.json()),
          fetch(BASE + '/api/config').then(r => r.json())
        ]);

        document.getElementById('st-bridge').textContent = 'Connected';
        document.getElementById('st-bridge').className = 'status-value status-ok';
        document.getElementById('st-source').textContent = tokens.source || 'none';
        document.getElementById('st-source').className = 'status-value ' +
          (tokens.source && tokens.source !== 'none' ? 'status-ok' : 'status-warn');
        document.getElementById('st-plan').textContent = tokens.plan || '-';

        // Show error if any
        const errorEl = document.getElementById('st-error-row');
        if (tokens.source === 'none' && tokens.error) {
          errorEl.style.display = 'flex';
          document.getElementById('st-error').textContent = tokens.error.error || tokens.message || 'Unknown error';
          document.getElementById('st-error').className = 'status-value status-warn';
        } else if (tokens.source === 'none' && tokens.message) {
          errorEl.style.display = 'flex';
          document.getElementById('st-error').textContent = tokens.message;
          document.getElementById('st-error').className = 'status-value status-warn';
        } else {
          errorEl.style.display = 'none';
        }

        // Session (5h) usage
        const sPct = tokens.sessionPercent ?? tokens.percentUsed ?? 0;
        document.getElementById('st-session').textContent = sPct > 0 ? sPct.toFixed(1) + '%' : 'No data';
        const sBar = document.getElementById('st-session-bar');
        sBar.style.width = Math.min(sPct, 100) + '%';
        sBar.style.background = sPct > 80 ? '#e94560' : sPct > 50 ? '#ff9800' : '#4caf50';

        // Weekly (7d) usage
        const wPct = tokens.weeklyPercent ?? 0;
        document.getElementById('st-weekly').textContent = wPct > 0 ? wPct.toFixed(1) + '%' : 'No data';
        const wBar = document.getElementById('st-weekly-bar');
        wBar.style.width = Math.min(wPct, 100) + '%';
        wBar.style.background = wPct > 80 ? '#e94560' : wPct > 50 ? '#ff9800' : '#4caf50';

        // Reset times
        document.getElementById('st-session-reset').textContent = tokens.sessionResetsAt
          ? new Date(tokens.sessionResetsAt).toLocaleString()
          : '-';
        document.getElementById('st-weekly-reset').textContent = tokens.weeklyResetsAt
          ? new Date(tokens.weeklyResetsAt).toLocaleString()
          : '-';

        // Severity
        const sev = tokens.severity || '-';
        const sevEl = document.getElementById('st-severity');
        sevEl.textContent = sev;
        sevEl.className = 'status-value ' +
          (sev === 'critical' ? 'status-warn' : sev === 'normal' ? 'status-ok' : '');

        // Show masked indicators for existing credentials
        if (config.providers?.hasSessionKey) {
          document.getElementById('in-session').placeholder = '••••••••••  (configured)';
        }
        if (config.providers?.hasOAuthToken) {
          document.getElementById('in-oauth').placeholder = '••••••••••  (configured)';
        }
        if (config.providers?.hasApiKey) {
          document.getElementById('in-apikey').placeholder = '••••••••••  (configured)';
        }
      } catch (e) {
        document.getElementById('st-bridge').textContent = 'Error';
        document.getElementById('st-bridge').className = 'status-value status-warn';
      }
    }

    async function saveCredentials() {
      const session = document.getElementById('in-session').value.trim();
      const oauth = document.getElementById('in-oauth').value.trim();
      const apikey = document.getElementById('in-apikey').value.trim();

      if (!session && !oauth && !apikey) {
        showToast('Enter at least one credential', 'error');
        return;
      }

      const body = { providers: {} };
      if (session) body.providers.sessionKey = session;
      if (oauth) body.providers.oauthToken = oauth;
      if (apikey) body.providers.apiKey = apikey;

      try {
        const res = await fetch(BASE + '/api/config', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body)
        });
        const data = await res.json();

        if (data.saved) {
          showToast('Saved! Testing connection...', 'success');
          // Clear inputs
          document.getElementById('in-session').value = '';
          document.getElementById('in-oauth').value = '';
          document.getElementById('in-apikey').value = '';
          // Wait for the fetch to complete, then check for errors
          setTimeout(async () => {
            await loadStatus();
            const tokens = await fetch(BASE + '/api/tokens').then(r => r.json());
            if (tokens.source && tokens.source !== 'none') {
              showToast('Connected! Data is flowing.', 'success');
            } else if (tokens.error?.error) {
              showToast('Error: ' + tokens.error.error, 'error');
            } else {
              showToast('Saved but no data yet — check the error above', 'error');
            }
          }, 3000);
        } else {
          showToast('Could not save config', 'error');
        }
      } catch (e) {
        showToast('Error: ' + e.message, 'error');
      }
    }

    async function testConnection() {
      try {
        const res = await fetch(BASE + '/api/action', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'refresh' })
        });
        const data = await res.json();
        if (data.success) {
          showToast('Connection OK!', 'success');
          setTimeout(loadStatus, 1000);
        } else {
          showToast('Test failed: ' + (data.error || 'unknown'), 'error');
        }
      } catch (e) {
        showToast('Error: ' + e.message, 'error');
      }
    }

    function showToast(msg, type) {
      const t = document.getElementById('toast');
      t.textContent = msg;
      t.className = 'toast ' + type;
      setTimeout(() => { t.className = 'toast'; }, 4000);
    }

    // Auto-refresh every 30s
    loadStatus();
    setInterval(loadStatus, 30000);
  </script>
</body>
</html>`;
}
