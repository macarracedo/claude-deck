/**
 * Shared inspector logic. Each page holds a <form id="settings"> whose field names are
 * the setting keys, and calls ClaudeDeckInspector.start({ onChange }).
 * Changes are saved as they are made; the bridge URL is shared by every button.
 */
const ClaudeDeckInspector = (() => {
  const { APP_ID, DEFAULT_BRIDGE_URL, normalize } = globalThis.ClaudeDeckSettings;
  const form = document.getElementById('settings');

  let stored = {};         // last params known to Studio, including keys this page doesn't edit
  let globalSettings = {};
  let onChange = () => {};

  document.getElementById('shared').innerHTML = `
    <div class="uspi-heading" data-localize>Bridge</div>
    <div class="uspi-item">
      <div class="uspi-item-label" data-localize>Bridge URL</div>
      <input type="text" class="uspi-item-value" id="bridgeUrl" placeholder="${DEFAULT_BRIDGE_URL}">
    </div>
    <div class="uspi-item">
      <div class="uspi-item-label" data-localize>Status</div>
      <div class="uspi-item-value" id="bridgeStatus">…</div>
    </div>
    <div class="uspi-item">
      <div class="uspi-item-label empty"></div>
      <a id="openDashboard" data-localize>Open dashboard in browser</a>
    </div>`;
  const urlInput = document.getElementById('bridgeUrl');
  const statusEl = document.getElementById('bridgeStatus');

  const bridgeUrl = () => (globalSettings.bridgeUrl || DEFAULT_BRIDGE_URL).replace(/\/+$/, '');

  function readForm() {
    const values = {};
    for (const el of form.elements) {
      if (!el.name) continue;
      if (el.type === 'checkbox') {
        values[el.name] = values[el.name] || [];
        if (el.checked) values[el.name].push(el.value);
      } else {
        values[el.name] = el.value;
      }
    }
    return values;
  }

  function fillForm(values) {
    for (const el of form.elements) {
      if (!(el.name in values) || el === document.activeElement) continue;
      if (el.type === 'checkbox') el.checked = values[el.name].includes(el.value);
      else el.value = values[el.name];
    }
    onChange(readForm());
  }

  function receive(params) {
    if (!params) return;
    stored = { ...stored, ...params };
    fillForm(normalize($UD.uuid, stored));
  }

  function save() {
    stored = { ...stored, ...readForm() };
    onChange(readForm());
    $UD.sendParamFromPlugin(stored);
  }

  async function checkBridge() {
    const describe = (p) => {
      if (p.status !== 'connected') return `${p.name}: ${p.status}`;
      const parts = [['5h', p.session], ['7d', p.weekly]].filter(([, q]) => q).map(([l, q]) => `${l} ${Math.round(q.percentUsed)}%`);
      return `${p.name}: ${parts.join(' · ')} ${$UD.t('used')}`;
    };
    try {
      const res = await fetch(`${bridgeUrl()}/api/providers`, { signal: AbortSignal.timeout(4000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const { providers } = await res.json();
      statusEl.textContent = providers.map(describe).join('\n');
      statusEl.className = 'uspi-item-value ok';
    } catch {
      statusEl.textContent = $UD.t('Disconnected — it starts with Ulanzi Studio');
      statusEl.className = 'uspi-item-value err';
    }
  }

  function start(options = {}) {
    onChange = options.onChange || onChange;

    form.addEventListener('submit', (e) => e.preventDefault());
    form.addEventListener('change', (e) => {
      // A cycling button needs at least one page.
      if (e.target.type === 'checkbox' && readForm()[e.target.name].length === 0) e.target.checked = true;
      save();
    });
    urlInput.addEventListener('change', () => {
      globalSettings = { ...globalSettings, bridgeUrl: urlInput.value.trim() };
      $UD.setGlobalSettings(globalSettings);
      checkBridge();
    });
    document.getElementById('openDashboard').addEventListener('click', () => $UD.openUrl(`${bridgeUrl()}/settings`, false));

    $UD.onConnected(() => $UD.getGlobalSettings());
    $UD.onAdd((d) => receive(d.param));
    $UD.onParamFromApp((d) => receive(d.param));
    $UD.onParamFromPlugin((d) => receive(d.param));
    $UD.onDidReceiveSettings((d) => receive(d.settings));
    $UD.onDidReceiveGlobalSettings((d) => {
      globalSettings = d.settings || {};
      if (urlInput !== document.activeElement) urlInput.value = globalSettings.bridgeUrl || '';
      checkBridge();
    });

    // Studio passes the real action UUID as ?uuid=; the argument is only the fallback.
    $UD.connect(`${APP_ID}.${options.fallbackAction}`);
    fillForm(normalize($UD.uuid, stored));
    checkBridge();
    setInterval(checkBridge, 5000);
  }

  return { start };
})();
