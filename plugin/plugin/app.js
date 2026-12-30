/**
 * Claude Deck — Ulanzi Studio Node.js plugin (manifest CodePath: plugin/app.js).
 *
 * Polls the local bridge for Claude / Antigravity CLI quotas and draws the buttons.
 * Starts the bundled bridge when none is running.
 * Settings schema lives in settings.js, drawing in render.js.
 */

import { fork } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import UlanziApi from '../libs/plugin-common-node/index.js';
import './settings.js';
import { renderOffline, renderQuick, renderQuota, renderStatus } from './render.js';

const { APP_ID, DEFAULT_BRIDGE_URL, kindOf, normalize, pressAction } = globalThis.ClaudeDeckSettings;
const POLL_INTERVAL = 5000;
const POLL_TIMEOUT = 4000;
const REFRESH_TIMEOUT = 30000; // `agy usage` alone may take up to 20s
const FEEDBACK_MS = 1500;
const BRIDGE_RETRY_MS = 30000;
const OFFLINE_AFTER = 2; // consecutive failed polls, so one hiccup doesn't blank the keys
// Polling at the server's keep-alive timeout reuses sockets just as they close (ECONNRESET).
const NO_REUSE = { Connection: 'close' };

const $UD = new UlanziApi();

// ─── State ───────────────────────────────────────────────────────
const buttons = new Map();   // context -> { kind, raw, settings, active, cycleIndex, feedback }
let globalSettings = {};
let providersData = null;    // last GET /api/providers response
let bridgeConnected = false;
let failedPolls = 0;
let pollTimer = null;

function getBridgeUrl() {
  // Per-button URLs are a leftover from older inspectors; the global one wins.
  const legacy = [...buttons.values()].map((b) => b.raw.bridgeUrl).find((u) => u && u !== DEFAULT_BRIDGE_URL);
  return (globalSettings.bridgeUrl || legacy || DEFAULT_BRIDGE_URL).replace(/\/+$/, '');
}

// ─── Rendering ───────────────────────────────────────────────────
function drawButton(btn) {
  const s = btn.settings;
  if (btn.kind === 'quickaction') return renderQuick(s.actionType, s.label, btn.feedback);
  if (!bridgeConnected) return renderOffline(btn.kind === 'agentstatus' ? 'STATUS' : 'QUOTA', s.viz === 'wide');
  if (btn.kind === 'agentstatus') return renderStatus(providersData, s.provider);

  const cycling = s.provider === 'cycle';
  const index = btn.cycleIndex % s.cycleItems.length;
  return renderQuota(providersData, cycling ? s.cycleItems[index] : s.provider, {
    viz: s.viz,
    window: s.window,
    metric: s.metric,
    dots: cycling ? { index, count: s.cycleItems.length } : null
  });
}

function renderButton(context) {
  const btn = buttons.get(context);
  if (!btn || !btn.active) return;
  const icon = Buffer.from(drawButton(btn), 'utf-8').toString('base64');
  $UD.setBaseDataIcon(context, `data:image/svg+xml;base64,${icon}`);
}

function renderAll() {
  for (const context of buttons.keys()) renderButton(context);
}

// ─── Bridge ──────────────────────────────────────────────────────
let bridgeProcess = null;
let lastBridgeStart = 0;

/** Start our own bridge, unless the user points to one on another machine. */
function ensureBridge(failedUrl) {
  if (bridgeProcess || Date.now() - lastBridgeStart < BRIDGE_RETRY_MS) return;
  if (failedUrl !== getBridgeUrl()) return; // the setting changed meanwhile; the new URL gets its own poll
  const url = URL.canParse(failedUrl) ? new URL(failedUrl) : null;
  if (!url || !['127.0.0.1', 'localhost'].includes(url.hostname)) return;

  // Bundled as bridge/ when installed, src/ when running from the repo.
  const script = ['../bridge/bridge-server.js', '../../src/bridge-server.js']
    .map((p) => fileURLToPath(new URL(p, import.meta.url)))
    .find((p) => fs.existsSync(p));
  if (!script) return;

  lastBridgeStart = Date.now();
  let log = 'ignore';
  try {
    const dir = path.join(os.homedir(), '.claude-deck');
    fs.mkdirSync(dir, { recursive: true });
    log = fs.openSync(path.join(dir, 'bridge.log'), 'w');
  } catch { /* run without a log */ }

  bridgeProcess = fork(script, [`--port=${url.port || 80}`], {
    stdio: ['ignore', log, log, 'ipc'],
    windowsHide: true
  });
  if (typeof log === 'number') fs.closeSync(log);
  bridgeProcess.on('error', (e) => console.warn(`[claude-deck] Could not start bridge: ${e.message}`));
  bridgeProcess.on('exit', () => { bridgeProcess = null; });
  setTimeout(pollBridge, 1500);
}

async function pollBridge() {
  const url = getBridgeUrl();
  try {
    const res = await fetch(`${url}/api/providers`, { headers: NO_REUSE, signal: AbortSignal.timeout(POLL_TIMEOUT) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    providersData = await res.json();
    bridgeConnected = true;
    failedPolls = 0;
  } catch {
    if (++failedPolls >= OFFLINE_AFTER) bridgeConnected = false;
    ensureBridge(url);
  }
  renderAll();
}

function startPolling() {
  if (pollTimer) return;
  pollTimer = setInterval(pollBridge, POLL_INTERVAL);
  pollBridge();
}

function stopPolling() {
  clearInterval(pollTimer);
  pollTimer = null;
}

/** True only when every enabled provider really returned fresh data. */
async function refreshProviders() {
  try {
    const res = await fetch(`${getBridgeUrl()}/api/action`, {
      method: 'POST',
      headers: { ...NO_REUSE, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'refresh' }),
      signal: AbortSignal.timeout(REFRESH_TIMEOUT)
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
  } catch (e) {
    console.warn(`[claude-deck] Refresh failed: ${e.message}`);
    await pollBridge();
    return false;
  }
  await pollBridge();
  const enabled = (providersData?.providers || []).filter((p) => p.status !== 'disabled');
  return bridgeConnected && enabled.every((p) => p.status === 'connected' && !p.stale);
}

// ─── Press actions ───────────────────────────────────────────────
async function refreshFrom(context) {
  const btn = buttons.get(context);
  if (!btn || btn.feedback === 'busy') return;
  btn.feedback = 'busy';
  renderButton(context);
  const ok = await refreshProviders();
  btn.feedback = ok ? 'ok' : 'error';
  // Only Quick Action draws the feedback itself; elsewhere let Studio flag the failure.
  if (!ok && btn.kind !== 'quickaction') $UD.showAlert(context);
  renderButton(context);
  setTimeout(() => {
    btn.feedback = undefined;
    renderButton(context);
  }, FEEDBACK_MS);
}

function cycle(context) {
  const btn = buttons.get(context);
  btn.cycleIndex = (btn.cycleIndex + 1) % btn.settings.cycleItems.length;
  btn.raw = { ...btn.raw, cycleIndex: btn.cycleIndex };
  $UD.sendParamFromPlugin(btn.raw, context); // persists the page across restarts
  renderButton(context);
}

function cycleAll() {
  for (const [context, btn] of buttons) {
    if (btn.settings.provider === 'cycle') cycle(context);
  }
}

const openDashboard = () => $UD.openUrl(`${getBridgeUrl()}/settings`, false);

function onPress(context) {
  const btn = buttons.get(context);
  if (!btn) return;
  const action = btn.kind === 'quickaction' ? btn.settings.actionType
    : btn.kind === 'agentstatus' ? btn.settings.press
    : pressAction(btn.settings);

  if (action === 'settings' || action === 'dashboard') openDashboard();
  else if (action === 'cycle') btn.kind === 'quickaction' ? cycleAll() : cycle(context);
  else refreshFrom(context);
}

// ─── Ulanzi events ───────────────────────────────────────────────
function updateSettings(context, incoming) {
  const btn = buttons.get(context);
  if (!btn || !incoming) return;
  // The runtime owns the current page: an inspector may echo back an older one.
  btn.raw = { ...btn.raw, ...incoming, cycleIndex: btn.cycleIndex };
  btn.settings = normalize(btn.kind, btn.raw);
  renderButton(context);
}

console.log(`[claude-deck] Starting plugin (node ${process.version})`);
$UD.connect(APP_ID);

$UD.onConnected(() => {
  console.log('[claude-deck] Connected to Ulanzi Studio');
  $UD.getGlobalSettings();
  startPolling();
});

$UD.onAdd(({ context, uuid, param }) => {
  const existing = buttons.get(context);
  const raw = param && Object.keys(param).length ? param : existing?.raw || {};
  const kind = kindOf(uuid);
  buttons.set(context, {
    kind,
    raw,
    settings: normalize(kind, raw),
    active: true,
    cycleIndex: existing?.cycleIndex ?? (Number.isInteger(raw.cycleIndex) && raw.cycleIndex >= 0 ? raw.cycleIndex : 0)
  });
  startPolling();
  renderButton(context);
});

$UD.onRun(({ context }) => onPress(context));

$UD.onSetActive(({ context, active }) => {
  const btn = buttons.get(context);
  if (btn) {
    btn.active = active !== false;
    renderButton(context);
  }
  if ([...buttons.values()].some((b) => b.active)) startPolling();
  else stopPolling();
});

$UD.onClear(({ param }) => {
  for (const item of param || []) buttons.delete(item.context);
  if (buttons.size === 0) stopPolling();
});

$UD.onParamFromApp(({ context, param }) => updateSettings(context, param));
$UD.onParamFromPlugin(({ context, param }) => updateSettings(context, param));
$UD.onDidReceiveSettings(({ context, settings }) => updateSettings(context, settings));

$UD.onDidReceiveGlobalSettings(({ settings }) => {
  const before = getBridgeUrl();
  globalSettings = settings || {};
  if (getBridgeUrl() !== before) pollBridge();
});

$UD.onError((err) => console.warn('[claude-deck] WebSocket error:', err));

$UD.onClose(() => {
  console.log('[claude-deck] WebSocket closed');
  stopPolling();
});
