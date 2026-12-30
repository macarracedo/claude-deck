/**
 * Button settings schema, shared by the Node runtime (`import './settings.js'`)
 * and the property inspectors (`<script src>`; ES modules don't load over file://).
 * Must therefore stay a plain script: no import/export.
 */
(() => {
  const APP_ID = 'com.claudedeck.ulanzistudio.claudedeck';
  const DEFAULT_BRIDGE_URL = 'http://127.0.0.1:17824';

  const CYCLE_ITEMS = ['all', 'claude', 'antigravity'];
  const PROVIDERS = [...CYCLE_ITEMS, 'urgent', 'cycle'];
  const VIZ = ['bar', 'ring', 'rings', 'numeric', 'wide'];
  const WINDOWS = ['auto', 'session', 'weekly'];
  const METRICS = ['used', 'left'];
  const PRESS = ['auto', 'cycle', 'refresh', 'dashboard'];
  const QUICK_ACTIONS = ['refresh', 'settings', 'cycle'];

  const pick = (value, allowed, fallback) => (allowed.includes(value) ? value : fallback);
  const kindOf = (uuid) => String(uuid || '').split('.').pop();

  /** Fill defaults and translate settings saved by v0.3.0-era inspectors (`displayMode`). */
  function normalize(uuid, raw = {}) {
    const kind = kindOf(uuid);

    if (kind === 'quickaction') {
      return {
        actionType: pick(raw.actionType, QUICK_ACTIONS, 'refresh'),
        label: String(raw.label ?? '').trim()
      };
    }

    if (kind === 'agentstatus') {
      return {
        provider: pick(raw.provider, CYCLE_ITEMS, 'all'),
        press: pick(raw.press, ['refresh', 'dashboard'], 'refresh')
      };
    }

    const legacyViz = raw.displayMode === 'wide' ? 'wide' : 'bar';
    const legacyWindow = pick(raw.displayMode, WINDOWS, 'auto');
    const items = [].concat(raw.cycleItems ?? []);
    const cycleItems = CYCLE_ITEMS.filter((id) => items.includes(id));

    return {
      provider: pick(raw.provider, PROVIDERS, kind === 'sessioninfo' ? 'all' : 'cycle'),
      cycleItems: cycleItems.length ? cycleItems : [...CYCLE_ITEMS],
      viz: pick(raw.viz, VIZ, legacyViz),
      window: pick(raw.window, WINDOWS, legacyWindow),
      metric: pick(raw.metric, METRICS, 'used'),
      press: pick(raw.press, PRESS, 'auto')
    };
  }

  /** What a press does. "cycle" needs something to cycle through, otherwise it refreshes. */
  function pressAction(settings) {
    const cycling = settings.provider === 'cycle';
    if (settings.press === 'auto' || (settings.press === 'cycle' && !cycling)) {
      return cycling ? 'cycle' : 'refresh';
    }
    return settings.press;
  }

  globalThis.ClaudeDeckSettings = { APP_ID, DEFAULT_BRIDGE_URL, kindOf, normalize, pressAction };
})();
