/**
 * Claude Deck v0.2.0 — Ulanzi Studio Plugin
 *
 * Monitors Claude usage quota and local sessions via the bridge server.
 * Renders live status icons on Ulanzi D200X buttons.
 *
 * Architecture:
 *   [This plugin] ↔ WebSocket ↔ [UlanziStudio] ↔ USB ↔ [D200X]
 *       ↕ (HTTP polling)
 *   [Bridge Server (localhost:17824)]
 *       ↕
 *   [Anthropic API / Local session files]
 */

import UlanziApi from '../libs/plugin-common-node/index.js';

const $UD = new UlanziApi();

// ─── State ───────────────────────────────────────────────────────
const buttons = new Map();   // context → { action, settings, active }
let usageData = null;        // from /api/usage
let tokensData = null;       // from /api/tokens
let sessionsData = null;     // from /api/sessions

const DEFAULT_BRIDGE_URL = 'http://127.0.0.1:17824';
const POLL_INTERVAL = 3000;

// Get the bridge URL from any button's settings, or fall back to default
function getBridgeUrl() {
  for (const btn of buttons.values()) {
    if (btn.settings?.bridgeUrl) return btn.settings.bridgeUrl.replace(/\/+$/, '');
  }
  return DEFAULT_BRIDGE_URL;
}

// ─── Colors ─────────────────────────────────────────────────────
const C = {
  bg:       '#1a1a2e',
  bgLight:  '#16213e',
  primary:  '#e94560',
  secondary:'#0f3460',
  accent:   '#533483',
  text:     '#ffffff',
  dim:      '#a0a0b0',
  success:  '#00d26a',
  warning:  '#ffc107',
  error:    '#ff4444',
  info:     '#4fc3f7',
  offline:  '#636e72',
};

// ─── SVG Icon Rendering ────────────────────────────────────────
function escapeXml(str) {
  return String(str).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}

function svgToBase64(svg) {
  return Buffer.from(svg).toString('base64');
}

function renderStatusIcon(connected, activeSessions) {
  const color = !connected ? C.offline : activeSessions > 0 ? C.success : C.dim;
  const label = !connected ? 'OFFLINE' : activeSessions > 0 ? 'ACTIVE' : 'IDLE';
  const w = 144, h = 144;

  return svgToBase64(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  <rect width="${w}" height="${h}" rx="12" fill="${C.bg}"/>
  <circle cx="${w/2}" cy="44" r="16" fill="${color}" opacity="0.9"/>
  <circle cx="${w/2}" cy="44" r="8" fill="${color}"/>
  <text x="${w/2}" y="88" text-anchor="middle" font-family="Arial,sans-serif" font-size="18" font-weight="bold" fill="${C.text}">${label}</text>
  <text x="${w/2}" y="116" text-anchor="middle" font-family="Arial,sans-serif" font-size="14" fill="${C.dim}">Claude</text>
</svg>`);
}

function renderTokensIcon(used, limit, pct, plan) {
  const w = 144, h = 144;
  const p = Math.min(pct || 0, 100);
  const barW = 100;
  const filled = (barW * p) / 100;
  const color = p > 90 ? C.error : p > 70 ? C.warning : C.success;
  const dispUsed = used > 999 ? `${(used/1000).toFixed(1)}k` : String(used || 0);
  const dispLimit = limit > 999 ? `${(limit/1000).toFixed(1)}k` : String(limit || '?');

  return svgToBase64(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  <rect width="${w}" height="${h}" rx="12" fill="${C.bg}"/>
  <text x="${w/2}" y="40" text-anchor="middle" font-family="Arial,sans-serif" font-size="28" font-weight="bold" fill="${color}">${Math.round(p)}%</text>
  <rect x="22" y="56" width="${barW}" height="14" rx="7" fill="${C.secondary}"/>
  <rect x="22" y="56" width="${Math.max(filled, 2)}" height="14" rx="7" fill="${color}"/>
  <text x="${w/2}" y="96" text-anchor="middle" font-family="Arial,sans-serif" font-size="14" fill="${C.text}">${dispUsed}/${dispLimit}</text>
  <text x="${w/2}" y="122" text-anchor="middle" font-family="Arial,sans-serif" font-size="12" fill="${C.dim}">${escapeXml((plan || 'messages').substring(0, 14))}</text>
</svg>`);
}

function renderSessionsIcon(total, active) {
  const w = 144, h = 144;
  return svgToBase64(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  <rect width="${w}" height="${h}" rx="12" fill="${C.bg}"/>
  <text x="${w/2}" y="52" text-anchor="middle" font-family="Arial,sans-serif" font-size="40" font-weight="bold" fill="${active > 0 ? C.success : C.dim}">${active}</text>
  <text x="${w/2}" y="80" text-anchor="middle" font-family="Arial,sans-serif" font-size="14" fill="${C.text}">ACTIVE</text>
  <text x="${w/2}" y="108" text-anchor="middle" font-family="Arial,sans-serif" font-size="14" fill="${C.dim}">${total} total</text>
</svg>`);
}

function renderQuickIcon(actionType) {
  const w = 144, h = 144;
  const labels = { refresh: '↻', settings: '⚙' };
  const names = { refresh: 'REFRESH', settings: 'SETTINGS' };
  const colors = { refresh: C.primary, settings: C.dim };

  return svgToBase64(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  <rect width="${w}" height="${h}" rx="12" fill="${C.bg}"/>
  <text x="${w/2}" y="70" text-anchor="middle" font-family="Arial,sans-serif" font-size="48" fill="${colors[actionType] || C.primary}">${labels[actionType] || '↻'}</text>
  <text x="${w/2}" y="110" text-anchor="middle" font-family="Arial,sans-serif" font-size="14" fill="${C.dim}">${names[actionType] || 'ACTION'}</text>
</svg>`);
}

function renderWideDashboard(tokens, sessions, connected) {
  const w = 458, h = 196;
  const pct = tokens?.percentUsed || 0;
  const barW = 300;
  const filled = (barW * Math.min(pct, 100)) / 100;
  const barColor = pct > 90 ? C.error : pct > 70 ? C.warning : C.success;
  const statusColor = !connected ? C.offline : C.success;

  return svgToBase64(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  <rect width="${w}" height="${h}" rx="12" fill="${C.bg}"/>
  <text x="24" y="36" font-family="Arial,sans-serif" font-size="18" font-weight="bold" fill="${C.primary}">Claude Deck</text>
  <circle cx="430" cy="28" r="6" fill="${statusColor}"/>
  <text x="24" y="68" font-family="Arial,sans-serif" font-size="12" fill="${C.dim}">Usage</text>
  <text x="434" y="68" text-anchor="end" font-family="Arial,sans-serif" font-size="14" font-weight="bold" fill="${barColor}">${Math.round(pct)}%</text>
  <rect x="24" y="78" width="${barW}" height="12" rx="6" fill="${C.secondary}"/>
  <rect x="24" y="78" width="${Math.max(filled, 2)}" height="12" rx="6" fill="${barColor}"/>
  <text x="334" y="88" font-family="Arial,sans-serif" font-size="10" fill="${C.dim}">${tokens?.used || 0}/${tokens?.limit || '?'}</text>
  <text x="24" y="124" font-family="Arial,sans-serif" font-size="11" fill="${C.dim}">Plan: <tspan fill="${C.text}">${escapeXml(tokens?.plan || '—')}</tspan></text>
  <text x="24" y="146" font-family="Arial,sans-serif" font-size="11" fill="${C.dim}">Sessions: <tspan fill="${C.text}">${sessions?.activeSessions || 0}</tspan></text>
  <text x="24" y="180" font-family="Arial,sans-serif" font-size="9" fill="${C.accent}">github.com/manucouto1/claude-deck</text>
</svg>`);
}

// ─── Bridge Communication ───────────────────────────────────────
let pollTimer = null;
let bridgeConnected = false;

async function pollBridge() {
  try {
    const ctrl = new AbortController();
    const to = setTimeout(() => ctrl.abort(), 3000);

    // Fetch tokens and sessions in parallel
    const bridgeUrl = getBridgeUrl();
    const [tokensRes, sessionsRes] = await Promise.all([
      fetch(`${bridgeUrl}/api/tokens`, { signal: ctrl.signal }).catch(() => null),
      fetch(`${bridgeUrl}/api/sessions`, { signal: ctrl.signal }).catch(() => null),
    ]);
    clearTimeout(to);

    if (tokensRes?.ok) tokensData = await tokensRes.json();
    if (sessionsRes?.ok) sessionsData = await sessionsRes.json();

    bridgeConnected = true;
    updateAllButtons();

  } catch {
    bridgeConnected = false;
    updateAllButtons();
  }
}

function startPolling() {
  if (pollTimer) return;
  pollTimer = setInterval(pollBridge, POLL_INTERVAL);
  pollBridge();
}

function stopPolling() {
  if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
}

// ─── Button Rendering ───────────────────────────────────────────
function updateAllButtons() {
  for (const [context, btn] of buttons) {
    if (!btn.active) continue;
    renderButton(context, btn);
  }
}

function renderButton(context, btn) {
  const { action, settings } = btn;
  let icon;

  switch (action) {
    case 'com.claudedeck.ulanzistudio.claudedeck.agentstatus':
      icon = renderStatusIcon(bridgeConnected, sessionsData?.activeSessions || 0);
      break;

    case 'com.claudedeck.ulanzistudio.claudedeck.tokencounter':
      icon = renderTokensIcon(
        tokensData?.used, tokensData?.limit,
        tokensData?.percentUsed, tokensData?.plan
      );
      break;

    case 'com.claudedeck.ulanzistudio.claudedeck.sessioninfo':
      icon = renderWideDashboard(tokensData, sessionsData, bridgeConnected);
      break;

    case 'com.claudedeck.ulanzistudio.claudedeck.quickaction':
      icon = renderQuickIcon(settings?.actionType || 'refresh');
      break;

    default:
      return;
  }

  $UD.setImage(context, `data:image/svg+xml;base64,${icon}`);
}

// ─── Quick Actions ──────────────────────────────────────────────
async function executeQuickAction(actionType) {
  if (!bridgeConnected) return;
  try {
    await fetch(`${getBridgeUrl()}/api/action`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: actionType }),
    });
  } catch (e) {
    $UD.logMessage(`Action failed: ${e.message}`, 'error');
  }
}

// ─── SDK Events ─────────────────────────────────────────────────
$UD.connect('com.claudedeck.ulanzistudio.claudedeck');

$UD.onAdd((data) => {
  const { context, action, param } = data;
  buttons.set(context, { action, settings: param || {}, active: true });
  if (buttons.size === 1) startPolling();
  renderButton(context, buttons.get(context));
});

$UD.onRun((data) => {
  const btn = buttons.get(data.context);
  if (!btn) return;
  if (btn.action === 'com.claudedeck.ulanzistudio.claudedeck.quickaction') {
    executeQuickAction(btn.settings?.actionType || 'refresh');
  }
});

$UD.onKeyDown(() => {});
$UD.onKeyUp(() => {});

$UD.onSetActive((data) => {
  const btn = buttons.get(data.context);
  if (btn) {
    btn.active = data.active;
    if (data.active) renderButton(data.context, btn);
  }
  const anyActive = [...buttons.values()].some(b => b.active);
  if (anyActive) startPolling(); else stopPolling();
});

$UD.onClear((data) => {
  const contexts = Array.isArray(data) ? data : [data];
  for (const ctx of contexts) buttons.delete(typeof ctx === 'string' ? ctx : ctx.context);
  if (buttons.size === 0) stopPolling();
});

$UD.onParamFromApp((data) => {
  const btn = buttons.get(data.context);
  if (btn) { btn.settings = { ...btn.settings, ...data.param }; renderButton(data.context, btn); }
});

$UD.onDialRotate(() => {});

$UD.toast('Claude Deck v0.2.0 loaded!');
$UD.logMessage('Claude Deck plugin v0.2.0 started', 'info');
